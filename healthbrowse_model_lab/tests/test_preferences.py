import copy
import json
from pathlib import Path
import tempfile
import unittest

from hb_model_lab.preferences import dpo_examples, load_pairs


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
