"""Train and save a research-only DPO adapter with a frozen 4-bit base."""
from datetime import datetime, timezone
from importlib.metadata import version
from importlib.util import find_spec
import json
from pathlib import Path

from .data import digest
from .preferences import dpo_examples, load_pairs
from .training import load_config, preflight


def train_preferences(config_path, train_path, validation_path, output, *, smoke=False):
    config = load_config(config_path)
    train_rows, validation_rows = load_pairs(train_path, validation_path, smoke=smoke)
    output = Path(output)
    if output.exists():
        raise ValueError("Choose a new output directory")
    check = preflight(config_path)
    if not check["cuda"] or not all(check["packages"].values()) or not all(find_spec(n) for n in ("trl", "datasets")):
        raise RuntimeError("DPO training requires a CUDA GPU and the [train,dpo] dependencies")

    import torch
    from datasets import Dataset
    from peft import LoraConfig
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig, set_seed
    from trl import DPOConfig, DPOTrainer

    set_seed(config["seed"])
    bf16 = torch.cuda.is_bf16_supported()
    dtype = torch.bfloat16 if bf16 else torch.float16
    base = config["base_model"]
    options = {"revision": config["revision"], "trust_remote_code": False}
    # Hugging Face uses the current runtime's HF_TOKEN when the base requires authentication.
    tokenizer = AutoTokenizer.from_pretrained(base, **options)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    train_data = Dataset.from_list(dpo_examples(train_rows, tokenizer, config["max_length"]))
    validation_data = Dataset.from_list(dpo_examples(validation_rows, tokenizer, config["max_length"]))
    model = AutoModelForCausalLM.from_pretrained(
        base, **options, device_map={"": 0}, dtype=dtype,
        quantization_config=BitsAndBytesConfig(
            load_in_4bit=True, bnb_4bit_quant_type="nf4",
            bnb_4bit_use_double_quant=True, bnb_4bit_compute_dtype=dtype,
        ),
    )
    model.config.use_cache = False
    adapter = LoraConfig(
        r=config["lora_rank"], lora_alpha=config["lora_alpha"],
        lora_dropout=config["lora_dropout"], target_modules="all-linear",
        task_type="CAUSAL_LM", bias="none",
    )
    output.mkdir(parents=True, exist_ok=False)
    training = DPOConfig(
        output_dir=str(output / "checkpoints"), max_length=config["max_length"],
        beta=0.1, learning_rate=min(config["learning_rate"], 5e-6),
        per_device_train_batch_size=config["batch_size"], per_device_eval_batch_size=1,
        gradient_accumulation_steps=1 if smoke else config["gradient_accumulation_steps"],
        max_steps=1 if smoke else -1, num_train_epochs=config["epochs"],
        bf16=bf16, fp16=not bf16, gradient_checkpointing=True,
        optim="paged_adamw_8bit", eval_strategy="no", save_strategy="no",
        logging_steps=1 if smoke else 10, report_to="none", seed=config["seed"],
    )
    # TRL uses the adapter-disabled frozen base as the reference for PEFT training.
    trainer = DPOTrainer(
        model=model, args=training, train_dataset=train_data,
        eval_dataset=validation_data, processing_class=tokenizer, peft_config=adapter,
    )
    result = trainer.train()
    metrics = trainer.evaluate()
    adapter_dir = output / "adapter"
    trainer.save_model(str(adapter_dir))
    tokenizer.save_pretrained(adapter_dir)
    manifest = {
        "status": "trained", "method": "dpo-qlora", "config": config,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "smoke_only": smoke, "production_approved": False, "clinical_validation": "not_performed",
        "train_sha256": digest(train_path), "validation_sha256": digest(validation_path),
        "train_examples": len(train_rows), "validation_examples": len(validation_rows),
        "training_metrics": result.metrics, "evaluation_metrics": metrics,
        "adapter_sha256": digest(adapter_dir / "adapter_model.safetensors"),
        "adapter_config_sha256": digest(adapter_dir / "adapter_config.json"),
        "packages": {name: version(name) for name in ("torch", "transformers", "trl", "peft", "bitsandbytes", "datasets")},
    }
    (output / "run-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    return manifest
