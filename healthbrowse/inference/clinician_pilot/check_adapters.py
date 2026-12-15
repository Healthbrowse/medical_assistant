"""Reload the CPU pilot adapters and reproduce final-turn pair scores on one held-out case."""
import argparse
import json
import math
from pathlib import Path

import torch
import torch.nn.functional as F
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer
from train import PILOT, REVISION, SYSTEM, HOLDOUT, dataset


@torch.no_grad()
def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("run", type=Path)
    parser.add_argument("--local-pilot")
    opt = parser.parse_args()
    torch.set_num_threads(5)
    source = opt.local_pilot or PILOT
    kw = {} if opt.local_pilot else {"revision": REVISION}
    tok = AutoTokenizer.from_pretrained(source, **kw)
    metrics = json.loads((opt.run / "metrics.json").read_text())
    i = HOLDOUT[0]
    d = dataset()[1][i-1]
    history = [{"role": "system", "content": SYSTEM}] + d["prompt"]
    prefix = tok.apply_chat_template(history, add_generation_prompt=True)
    for stage in ("sft", "dpo"):
        base = AutoModelForCausalLM.from_pretrained(source, dtype=torch.float32, use_safetensors=True, **kw)
        model = PeftModel.from_pretrained(base, str(opt.run / stage)).eval()
        scores = []
        for key in ("chosen", "rejected"):
            ids = tok.apply_chat_template(history + d[key], return_tensors="pt")
            assert ids[0, :len(prefix)].tolist() == prefix
            logits = model(ids, use_cache=False).logits[0, len(prefix)-1:-1]
            scores.append(-F.cross_entropy(logits, ids[0, len(prefix):], reduction="sum").item())
        expected = metrics[stage+"_eval"][str(i)]["chosen_minus_rejected_logp"]
        assert math.isclose(scores[0]-scores[1], expected, abs_tol=0.005)
        print(stage, "reload OK", scores[0]-scores[1])
        del model, base


if __name__ == "__main__":
    main()
