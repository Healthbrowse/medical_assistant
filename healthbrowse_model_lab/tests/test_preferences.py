import copy
import json
from pathlib import Path
import tempfile
import unittest

from hb_model_lab.preferences import dpo_examples, load_pairs
from hb_model_lab.dpo import sft_reference
from hb_model_lab.data import digest
from hb_model_lab.training import load_config


ROOT = Path(__file__).resolve().parents[1]
TRAIN = ROOT / "data/examples/train.jsonl"
VALIDATION = ROOT / "data/examples/validation.jsonl"


class ByteTokenizer:
    def apply_chat_template(self, messages, *, tokenize, add_generation_prompt):
        text = "".join(f'{m["role"]}\n{m["content"]}\n' for m in messages)
        return list((text + ("assistant\n" if add_generation_prompt else "")).encode())


class PreferenceTests(unittest.TestCase):
    def test_smoke_pairs_validate_and_use_one_prompt_for_both_answers(self):
        train, validation = load_pairs(TRAIN, VALIDATION, smoke=True)
        self.assertEqual((len(train), len(validation)), (4, 4))
        pair = dpo_examples(train[:1], ByteTokenizer(), 24000)[0]
        self.assertEqual(set(pair), {"prompt", "chosen", "rejected"})
        self.assertEqual(pair["chosen"][0]["role"], "assistant")
        self.assertNotEqual(pair["chosen"], pair["rejected"])
        with self.assertRaisesRegex(ValueError, "truncate"):
            dpo_examples(train[:1], ByteTokenizer(), 10)

    def test_style_pairs_are_isolated_and_cannot_become_unreviewed_training_data(self):
        train_path = ROOT / "data/examples/clinician-style-train.jsonl"
        validation_path = ROOT / "data/examples/clinician-style-validation.jsonl"
        with self.assertRaisesRegex(ValueError, "Illustrative"):
            load_pairs(train_path, validation_path)
        train, validation = load_pairs(train_path, validation_path, smoke=True)
        self.assertEqual((len(train), len(validation)), (4, 2))
        for row in train + validation:
            self.assertEqual(row["target"]["status"], "answer")
            self.assertEqual(row["rejected"]["status"], "answer")
            self.assertFalse(row["review"]["preference_checked"])
            self.assertNotEqual(row["target"], row["rejected"])
        for pair in dpo_examples(train, ByteTokenizer(), 24000):
            self.assertIn("bottom line", pair["prompt"][0]["content"])

    def test_sft_reference_checks_method_hash_and_smoke_status_before_gpu(self):
        config = load_config(ROOT / "configs/llama3-8b-qlora.json")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            adapter = root / "adapter"
            adapter.mkdir()
            weights = adapter / "adapter_model.safetensors"
            weights.write_bytes(b"not real weights; manifest-only unit test")
            spec = adapter / "adapter_config.json"
            spec.write_text(json.dumps({"base_model_name_or_path": config["base_model"]}))
            manifest = {
                "status": "trained", "method": "sft-qlora", "config": config,
                "smoke_only": False, "adapter_sha256": digest(weights),
                "adapter_config_sha256": digest(spec), "train_sha256": digest(TRAIN),
            }
            manifest_file = root / "run-manifest.json"
            def save():
                manifest_file.write_text(json.dumps(manifest))
            save()
            self.assertEqual(sft_reference(adapter, config, VALIDATION), manifest)
            with self.assertRaisesRegex(ValueError, "reuse"):
                sft_reference(adapter, config, TRAIN)
            manifest["method"] = "dpo-qlora"; save()
            with self.assertRaisesRegex(ValueError, "completed SFT"):
                sft_reference(adapter, config, VALIDATION)
            manifest["method"] = "sft-qlora"; manifest["smoke_only"] = True; save()
            with self.assertRaisesRegex(ValueError, "Smoke-test"):
                sft_reference(adapter, config, VALIDATION)
            self.assertEqual(sft_reference(adapter, config, VALIDATION, smoke=True), manifest)
            weights.write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "hash mismatch"):
                sft_reference(adapter, config, VALIDATION, smoke=True)

    def test_unreviewed_rows_identical_answers_and_split_leakage_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "Illustrative"):
            load_pairs(TRAIN, VALIDATION)
        with self.assertRaisesRegex(ValueError, "leakage"):
            load_pairs(TRAIN, TRAIN, smoke=True)
        train, _ = load_pairs(TRAIN, VALIDATION, smoke=True)
        reviewed = copy.deepcopy(train)
        for row in reviewed:
            row.pop("example_only")
            row["review"] = {
                "status": "approved", "reviewer": "fixture-reviewer",
                "claim_support_checked": True,
            }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "pairs.jsonl"
            def save():
                path.write_text("".join(json.dumps(row) + "\n" for row in reviewed))
            save()
            with self.assertRaisesRegex(ValueError, "reviewed preference"):
                load_pairs(path, VALIDATION, smoke=True)
            for row in reviewed:
                row["review"].update(preference_checked=True, preference_reason="Cited answer addresses the request")
            save()
            self.assertEqual(len(load_pairs(path, VALIDATION, smoke=True)[0]), 4)
            reviewed[0]["rejected"] = reviewed[0]["target"]
            save()
            with self.assertRaisesRegex(ValueError, "must differ"):
                load_pairs(path, VALIDATION, smoke=True)
