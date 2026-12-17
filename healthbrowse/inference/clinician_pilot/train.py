"""Research only. Train assistant-only SFT followed by reference-based DPO."""
import argparse
import hashlib
import json
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PILOT = "HuggingFaceTB/SmolLM2-135M-Instruct"
LLAMA = "meta-llama/Llama-3.1-8B-Instruct"
REVISION = "12fd25f77366fa6b3b4b768ec3050bf629380bac"
SYSTEM = ("You are HealthBrowse AI, a clinical peer-consultation assistant. "
          "Lead with the decision and time-critical actions. Use concise clinical language. "
          "Ask focused questions when details are missing. Preserve uncertainty. "
          "Never invent findings, citations or doses.")
HOLDOUT = [3, 5, 8, 11]  # 1-based lines shared across the two stages
SEED = 42


def dataset():
    hashes, tables = {}, []
    for name in ("Consultations", "SFT", "DPO", "Review"):
        path = ROOT / "data" / f"HealthBrowse_{name}_12.jsonl"
        hashes[path.name] = hashlib.sha256(path.read_bytes()).hexdigest()
        rows = [json.loads(x) for x in path.read_text(encoding="utf8").splitlines()]
        if len(rows) != 12:
            raise ValueError(path)
        tables.append(rows)
    cases, sft, pairs, review = tables
    seen = set()
    for i, (case, s, d, meta) in enumerate(zip(*tables), 1):
        m = case["messages"]
        if not (m == s["messages"] == d["prompt"] + d["chosen"]
                and len(d["prompt"]) == 3 and meta["line"] == i
                and [x["role"] for x in m] == ["user", "assistant"] * 2
                and d["rejected"] == [{"role": "assistant", "content": case["rejected_assistant_turn"]}]
                and d["chosen"] != d["rejected"] and m[0]["content"] not in seen):
            raise ValueError(f"Invalid pair at line {i}")
        seen.add(m[0]["content"])
    return sft, pairs, hashes


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--llama", action="store_true", help="Llama 3.1 8B QLoRA on CUDA")
    args.add_argument("--output", type=Path, required=True)
    args.add_argument("--local-pilot", type=Path, help="Local snapshot of the pinned SmolLM2 revision")
    args.add_argument("--threads", type=int, default=5)
    opt = args.parse_args()
    sft, pairs, hashes = dataset()
    import torch
    import torch.nn.functional as F
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training

    torch.set_num_threads(opt.threads)
    torch.manual_seed(SEED)
    rng = random.Random(SEED)
    base = LLAMA if opt.llama else PILOT
    device = "cuda" if opt.llama else "cpu"
    if opt.llama and (opt.local_pilot or not torch.cuda.is_available()):
        raise RuntimeError("Use an authorized Llama checkpoint on CUDA without --local-pilot")
    source = str(opt.local_pilot or base)
    revision = {} if opt.llama or opt.local_pilot else {"revision": REVISION}
    tok = AutoTokenizer.from_pretrained(source, **revision)
    kwargs = dict(dtype=torch.float32)
    if opt.llama:
        dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
        kwargs = dict(device_map={"": 0}, dtype=dtype, quantization_config=BitsAndBytesConfig(
            load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_use_double_quant=True,
            bnb_4bit_compute_dtype=dtype))
    raw = AutoModelForCausalLM.from_pretrained(source, use_safetensors=True, **kwargs, **revision)
    raw.config.use_cache = False
    if opt.llama:
        raw = prepare_model_for_kbit_training(raw, gradient_checkpointing_kwargs={"use_reentrant": False})
    layers = raw.config.num_hidden_layers
    config = LoraConfig(task_type="CAUSAL_LM", r=8, lora_alpha=16, lora_dropout=0.,
                        target_modules=["q_proj", "v_proj"], bias="none",
                        layers_to_transform=None if opt.llama else list(range(layers-8, layers)))
    model = get_peft_model(raw, config)
    model.peft_config["default"].base_model_name_or_path = base
    if not opt.llama:
        model.peft_config["default"].revision = REVISION
    params = [p for p in model.parameters() if p.requires_grad]
    out = opt.output
    out.mkdir(parents=True, exist_ok=False)
    lines = [i for i in range(1, 13) if i not in HOLDOUT]
    report = dict(base=base, revision=raw.config._commit_hash if opt.llama else REVISION,
                  train_lines=lines, holdout_lines=HOLDOUT, seed=SEED, beta=0.1,
                  trainable_parameters=sum(p.numel() for p in params), sha256=hashes,
                  system=SYSTEM, clinical_review="pending", deployable=False)

    def encode(messages, final_only=False):
        def chat(history, gen=False):
            return tok.apply_chat_template([dict(role="system", content=SYSTEM)] + history,
                                           tokenize=True, add_generation_prompt=gen)
        ids = chat(messages)
        mask = [False] * len(ids)
        for j in ([len(messages)-1] if final_only else [1, 3]):
            prefix, end = chat(messages[:j], True), chat(messages[:j+1])
            if ids[:len(prefix)] != prefix or ids[:len(end)] != end or len(end) <= len(prefix):
                raise ValueError("Template boundary mismatch")
            mask[len(prefix):len(end)] = [True] * (len(end)-len(prefix))
        return torch.tensor([ids], device=device), torch.tensor(mask[1:], device=device)

    supervised = {i: encode(sft[i-1]["messages"]) for i in range(1, 13)}
    preference = {i: [encode(d["prompt"] + d[k], True) for k in ("chosen", "rejected")]
                  for i, d in enumerate(pairs, 1)}

    def logp(example, reduction="sum"):
        ids, mask = example
        logits = model(input_ids=ids).logits[0, :-1][mask].float()
        return -F.cross_entropy(logits, ids[0, 1:][mask], reduction=reduction)

    def margin(i):
        a, b = preference[i]
        return logp(a) - logp(b)

    @torch.no_grad()
    def evaluate():
        model.eval()
        return {str(i): {"assistant_nll": -logp(supervised[i], "mean").item(),
                         "chosen_minus_rejected_logp": margin(i).item()} for i in HOLDOUT}

    report["base_eval"] = evaluate()
    print("Base evaluation complete", flush=True)
    for stage, lr in [("sft", 2e-4), ("dpo", 1e-5)]:
        if stage == "dpo":
            model.eval()
            with torch.no_grad():
                ref = {i: margin(i).detach() for i in lines}
        optimizer = torch.optim.AdamW(params, lr=lr, weight_decay=0.)
        losses = []
        order = rng.sample(lines, len(lines))
        model.train()
        for i in order:
            optimizer.zero_grad(set_to_none=True)
            loss = (-logp(supervised[i], "mean") if stage == "sft" else
                    -F.logsigmoid(report["beta"] * (margin(i) - ref[i])))
            loss.backward()
            torch.nn.utils.clip_grad_norm_(params, 1., error_if_nonfinite=True)
            optimizer.step()
            losses.append(loss.item())
            print(stage, i, round(loss.item(), 5), flush=True)
        model.save_pretrained(out / stage, safe_serialization=True, save_embedding_layers=False)
        report[stage] = dict(lr=lr, order=order, losses=losses, mean_loss=sum(losses)/len(losses))
        report[stage+"_eval"] = evaluate()
        (out / "metrics.json").write_text(json.dumps(report, indent=2, allow_nan=False)+"\n")
    print("Finished", flush=True)


if __name__ == "__main__":
    main()
