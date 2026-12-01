"""Replay the uploaded Llama 3 8B DPO smoke adapter in isolation."""
import argparse
import json
import shutil
import tempfile
import zipfile
from pathlib import Path

import numpy as np
from safetensors import safe_open

from .data import digest, read_jsonl
from .evaluation import compare, evaluate
from .runtime import ModelRunner, adapter_manifest
from .training import load_config

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "configs/llama3-8b-qlora.json"
CASES = ("HBM-002", "HBM-004")
# Input and output widths on the pinned Llama 3 8B checkpoint.
SIZES = {"q_proj": (4096, 4096), "k_proj": (4096, 1024), "v_proj": (4096, 1024),
         "o_proj": (4096, 4096), "gate_proj": (4096, 14336), "up_proj": (4096, 14336),
         "down_proj": (14336, 4096)}


def check_weights(adapter, config):
    """Apply each actual adapter matrix pair to a deterministic input vector."""
    rng = np.random.default_rng(42)
    active = 0
    expected = set()
    rank = config["lora_rank"]
    with safe_open(str(adapter / "adapter_model.safetensors"), framework="numpy") as tensors:
        for layer in range(32):
            for name, (width, output) in SIZES.items():
                group = "self_attn" if name in ("q_proj", "k_proj", "v_proj", "o_proj") else "mlp"
                prefix = f"base_model.model.model.layers.{layer}.{group}.{name}"
                keys = [f"{prefix}.lora_{side}.weight" for side in ("A", "B")]
                expected.update(keys)
                left, right = [tensors.get_tensor(key) for key in keys]
                if left.shape != (rank, width) or right.shape != (output, rank):
                    raise ValueError(f"Unexpected adapter shape at {prefix}")
                x = rng.standard_normal(width).astype(np.float32)
                update = (right @ (left @ x)) * (config["lora_alpha"] / rank)
                if not np.isfinite(update).all():
                    raise ValueError(f"Non-finite adapter output at {prefix}")
                active += int(np.any(update))
        if set(tensors.keys()) != expected or not active:
            raise ValueError("Unexpected tensor inventory or entirely inactive adapter")
    return {"tensors_checked": len(expected), "projection_pairs": len(expected) // 2,
            "pairs_with_nonzero_update": active}


def run(archive, output, generate=False):
    config = load_config(CONFIG)
    output.mkdir(parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        adapter = root / "adapter"
        adapter.mkdir()
        with zipfile.ZipFile(archive) as source:
            for name, limit in [("run-manifest.json", 100_000), ("adapter/adapter_config.json", 100_000),
                                ("adapter/adapter_model.safetensors", 256_000_000)]:
                info = source.getinfo(name)
                if info.file_size > limit:
                    raise ValueError(f"Unexpected size for {name}")
                with source.open(info) as src, (root / name).open("wb") as dest:
                    shutil.copyfileobj(src, dest)
        manifest = adapter_manifest(adapter, config, allow_smoke=True)
        spec = json.loads((adapter / "adapter_config.json").read_text())
        if (manifest.get("method") != "dpo-qlora" or spec["peft_type"] != "LORA"
                or spec["r"] != config["lora_rank"] or spec["lora_alpha"] != config["lora_alpha"]
                or set(spec["target_modules"]) != set(SIZES)):
            raise ValueError("Expected the HealthBrowse Llama 3 8B DPO/LoRA configuration")
        report = {"archive_sha256": digest(archive), "adapter_sha256": manifest["adapter_sha256"],
                  "base_model": config["base_model"], "revision": config["revision"],
                  "smoke_only": manifest["smoke_only"], "production_approved": False,
                  "colab_validation_pairs": manifest["validation_examples"],
                  "colab_reported_metrics": manifest["evaluation_metrics"],
                  "local_weight_test": check_weights(adapter, config), "paired_generation": "pending"}
        result = output / "adapter-check.json"
        result.write_text(json.dumps(report, indent=2))
        if generate:
            runner = ModelRunner(CONFIG, adapter=adapter, allow_smoke=True)
            runner.config["max_new_tokens"] = 768
            rows = [row for row in read_jsonl(ROOT / "evaluation/benchmark.jsonl") if row["id"] in CASES]
            if {row["id"] for row in rows} != set(CASES):
                raise ValueError("Missing smoke benchmark questions")
            questions = output / "questions.jsonl"
            questions.write_text("".join(json.dumps(row) + "\n" for row in rows))
            corpus = ROOT / "data/education-corpus.jsonl.gz"
            with runner.model.disable_adapter():
                evaluate(CONFIG, questions, corpus, output / "base", baseline=True, runner=runner)
            evaluate(CONFIG, questions, corpus, output / "adapter", adapter=adapter, runner=runner)
            comparison = compare(output / "base", output / "adapter", output / "comparison.json")
            report.update(paired_generation="completed", max_new_tokens=768, comparison=comparison)
            result.write_text(json.dumps(report, indent=2))
        return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--generate", action="store_true", help="Run four paired cases on a CUDA GPU")
    args = parser.parse_args()
    print(json.dumps(run(args.archive, args.output, args.generate), indent=2))
