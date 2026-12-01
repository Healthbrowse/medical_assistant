"""Build DPO pairs for the isolated HealthBrowse model lab."""
import json

from .contracts import Query, validate_answer
from .data import read_jsonl, validate_rows, validate_splits
from .prompts import messages


def load_pairs(train_path, validation_path, *, smoke=False):
    splits = [read_jsonl(path) for path in (train_path, validation_path)]
    for rows in splits:
        validate_rows(rows, allow_examples=smoke)
        for row in rows:
            if row.get("example_only") and smoke:
                # Exercises the trainer without treating a fixture as human feedback.
                row.setdefault("rejected", {
                    "status": "insufficient_evidence",
                    "message": "I could not answer from the supplied passages.",
                })
            else:
                review = row.get("review", {})
                if not review.get("preference_checked") or not str(review.get("preference_reason") or "").strip():
                    raise ValueError("Each pair needs a reviewed preference and its reason")
            query = Query.model_validate(row["input"])
            chosen = validate_answer(row["target"], query)
            rejected = validate_answer(row.get("rejected"), query)
            if chosen == rejected:
                raise ValueError("Chosen and rejected answers must differ")
    validate_splits(*splits)
    for rows in splits:
        if {row["input"]["role"] for row in rows} != {"general", "clinician"}:
            raise ValueError("Each preference split must cover General and Clinicians")
    return splits


def dpo_examples(rows, tokenizer, max_length):
    examples = []
    for row in rows:
        query = Query.model_validate(row["input"])
        prompt = messages(query)
        candidates = {
            name: [{"role": "assistant", "content": json.dumps(row[field], ensure_ascii=False)}]
            for name, field in (("chosen", "target"), ("rejected", "rejected"))
        }
        prefix = tokenizer.apply_chat_template(prompt, tokenize=True, add_generation_prompt=True)
        for completion in candidates.values():
            ids = tokenizer.apply_chat_template(prompt + completion, tokenize=True, add_generation_prompt=False)
            if len(ids) > max_length or len(ids) <= len(prefix) or ids[:len(prefix)] != prefix:
                raise ValueError(f"Pair {row['id']} would truncate or misalign an answer. Shorten the evidence.")
        examples.append({"prompt": prompt, **candidates})
    return examples
