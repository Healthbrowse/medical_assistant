"""Validate the aligned source data, training split and saved scores without ML dependencies."""
import json
import math
from pathlib import Path
from train import dataset, HOLDOUT, PILOT, REVISION, SYSTEM

root = Path(__file__).parent
sft, pairs, hashes = dataset()
r = json.loads((root / "pilot_metrics.json").read_text())
assert r["base"] == PILOT and r["revision"] == REVISION and r["system"] == SYSTEM
assert r["sha256"] == hashes and r["deployable"] is False
assert r["holdout_lines"] == HOLDOUT and len(set(HOLDOUT)) == 4
train = r["train_lines"]
assert sorted(train + HOLDOUT) == list(range(1, 13))
review = [json.loads(x) for x in (root / "data/HealthBrowse_Review_12.jsonl").read_text().splitlines()]
assert len({review[i-1]["specialty"] for i in HOLDOUT}) == 4
for stage in ("base", "sft", "dpo"):
    if stage != "base":
        assert sorted(r[stage]["order"]) == train
        losses = r[stage]["losses"]
        assert len(losses) == 8 and all(math.isfinite(x) for x in losses)
        assert math.isclose(sum(losses)/8, r[stage]["mean_loss"])
    rows = r[stage+"_eval"]
    assert sorted(map(int, rows)) == HOLDOUT
    assert all(math.isfinite(x) for row in rows.values() for x in row.values())
    print(stage, "mean assistant NLL", round(sum(t["assistant_nll"] for t in rows.values()) / 4, 5))
gains = [r["dpo_eval"][i]["chosen_minus_rejected_logp"] - r["sft_eval"][i]["chosen_minus_rejected_logp"] for i in map(str, HOLDOUT)]
print("Positive relative preference margins", sum(g > 0 for g in gains), "of 4")
print("Relative margins", gains)
