"""Profile data stays in this layer. Food cache entries are never mutated."""

import math
import re

from fastapi import HTTPException

from .foods import FIELDS, public_name
from .models import ACTIVITY, DISCLAIMER, SOURCE, PlanRequest

GROUPS = (
    "milk dairy cheese whey casein yogurt butter cream paneer ghee curd buttermilk",
    "soy soya soybean soybeans tofu tempeh edamame",
    "egg eggs albumen",
    "tree-nut almond almonds walnut walnuts cashew cashews pistachio pistachios hazelnut hazelnuts pecan pecans macadamia",
    "peanut peanuts groundnut groundnuts",
    "fish salmon tuna sardine sardines cod trout tilapia",
    "shellfish prawn prawns shrimp crab lobster mollusk clam oyster",
    "gluten wheat barley rye spelt semolina",
    "sesame tahini",
)
REVIEW = (
    "Check ingredients, preparation and cross-contact for every food. "
    "Missing flags do not establish safety. Conditions and preferences are recorded only."
)


def terms(text):
    return set(re.findall(r"[^\W_]+", text.casefold()))


def flags(allergies, food):
    labels = food["labels"] or {}
    words = terms(" ".join([food["name"], *labels.get("cautions", [])]))
    found = []
    for allergy in allergies:
        tokens = terms(allergy)
        candidates = set(tokens)
        for group in GROUPS:
            keys = terms(group)
            if keys & tokens or ("almond" in keys and "nuts" in tokens):
                candidates.update(keys)
        if tokens.intersection({"nut", "nuts"}):
            candidates.update(("peanut", "peanuts", "groundnut", "groundnuts"))
        if words & candidates:
            found.append(allergy)
    return found


def rounded(values):
    return {k: None if v is None else round(v, 4) for k, v in values.items()}


def totals(rows):
    return rounded(
        {
            k: math.fsum(r[k] for r in rows)
            if all(r[k] is not None for r in rows)
            else None
            for k in FIELDS
        }
    )


async def calculate(req: PlanRequest, service):
    p = req.patient_profile
    sex = p.equation_sex or p.gender.lower()
    bmr = (
        10 * p.weight_kg
        + 6.25 * p.height_cm
        - 5 * p.age
        + (5 if sex == "male" else -161)
    )
    if bmr <= 0:
        raise HTTPException(422, "Measurements outside equation range")
    for meal in req.meals:
        for item in meal.foods:
            if item.name:
                public_name(item.name)
    meals, daily, warnings = [], [], []
    for meal in req.meals:
        rows, foods = [], []
        for item in meal.foods:
            food = await service.resolve(item)
            raw = {
                k: None if v is None else v * item.grams / 100
                for k, v in food["per_100g"].items()
            }
            rows.append(raw)
            daily.append(raw)
            hits = flags(p.allergies, food)
            if hits:
                warnings.append(
                    {
                        "slot": meal.slot,
                        "fdc_id": food["fdc_id"],
                        "possible_allergens": hits,
                    }
                )
            foods.append(
                {
                    **food,
                    "grams": item.grams,
                    "nutrients": rounded(raw),
                    "possible_allergens": hits,
                    "label_status": "available"
                    if food["labels"]
                    else ("unavailable" if service.labels else "disabled"),
                }
            )
        meals.append({"slot": meal.slot, "foods": foods, "totals": totals(rows)})
    return {
        "patient_profile": p.model_dump(),
        "bmi": round(p.weight_kg / (p.height_cm / 100) ** 2, 2),
        "equation_sex": sex,
        "activity_factor": ACTIVITY[p.activity_level],
        "bmr_kcal": round(bmr, 2),
        "tdee_kcal": round(bmr * ACTIVITY[p.activity_level], 2),
        "daily_totals": totals(daily),
        "meals": meals,
        "allergen_flags": warnings,
        "review_required": True,
        "review_note": REVIEW,
        "source": SOURCE,
        "disclaimer": DISCLAIMER,
    }
