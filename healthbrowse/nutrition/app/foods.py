"""Only reviewed ingredient strings and numeric USDA IDs cross this boundary."""

import asyncio
import math
from collections import OrderedDict, deque
from pathlib import Path
from time import monotonic
from typing import Protocol

import httpx
from fastapi import HTTPException

from .models import Settings

FDC = "https://api.nal.usda.gov/fdc/v1"
TYPES = ("Foundation", "SR Legacy", "Survey (FNDDS)")
NAMES = {
    s.strip()
    for line in Path(__file__).with_name("ingredients.txt").read_text().splitlines()
    for s in line.split("|")
    if s.strip()
}
# USDA nutrient IDs, preferred units and fallback energy calculation variants.
FIELDS = {
    "calories_kcal": ((1008, 2048, 2047), "kcal"),
    "protein_g": ((1003,), "g"),
    "carbs_g": ((1005,), "g"),
    "fat_g": ((1004,), "g"),
    "fiber_g": ((1079,), "g"),
    "sodium_mg": ((1093,), "mg"),
    "potassium_mg": ((1092,), "mg"),
    "sugar_g": ((2000, 1063), "g"),
    "calcium_mg": ((1087,), "mg"),
    "iron_mg": ((1089,), "mg"),
    "magnesium_mg": ((1090,), "mg"),
    "phosphorus_mg": ((1091,), "mg"),
    "zinc_mg": ((1095,), "mg"),
    "vitamin_a_rae_ug": ((1106,), "ug"),
    "vitamin_c_mg": ((1162,), "mg"),
    "vitamin_d_ug": ((1114,), "ug"),
    "vitamin_b12_ug": ((1178,), "ug"),
    "folate_ug": ((1177,), "ug"),
}


def public_name(value: str):
    key = " ".join(value.lower().split())
    if key not in NAMES:
        raise HTTPException(
            422, "Choose a catalog ingredient or use a USDA FDC ID. No free text."
        )
    return key


def normalize(row: dict):
    if row.get("dataType") not in TYPES:
        raise HTTPException(
            422, "Select a supported USDA generic food, not a product label."
        )
    amounts = {}
    for n in row["foodNutrients"]:
        nutrient = n.get("nutrient") or n
        key = nutrient.get("nutrientId", nutrient.get("id"))
        unit = (
            str(nutrient.get("unitName", ""))
            .lower()
            .replace("µ", "u")
            .replace("μ", "u")
        )
        value = n.get("amount", n.get("value"))
        if type(value) in (int, float) and math.isfinite(value) and 0 <= value <= 1e9:
            amounts[(key, unit)] = value
    nutrients = {
        k: next((amounts[i, u] for i in ids if (i, u) in amounts), None)
        for k, (ids, u) in FIELDS.items()
    }
    if not any(v is not None for v in nutrients.values()):
        raise ValueError("No usable nutrient rows")
    desc = " ".join(row["description"].split())
    if not desc or len(desc) > 400 or type(row["fdcId"]) is not int:
        raise ValueError("Invalid food")
    return {
        "fdc_id": row["fdcId"],
        "name": desc,
        "data_type": row["dataType"],
        "per_100g": nutrients,
        "source_url": f"https://fdc.nal.usda.gov/food-details/{row['fdcId']}/nutrients",
    }


class Labels(Protocol):
    async def lookup(self, food: str) -> dict: ...


class Edamam:
    def __init__(self, client, cfg):
        self.client, self.cfg = client, cfg

    async def lookup(self, food):
        # Only a USDA generic description, never the user's portion or profile.
        r = await self.client.get(
            "https://api.edamam.com/api/nutrition-data",
            params={
                "app_id": self.cfg.edamam_app_id.get_secret_value(),
                "app_key": self.cfg.edamam_app_key.get_secret_value(),
                "ingr": "100 g " + food,
            },
        )
        r.raise_for_status()
        data = r.json()
        keys = ("healthLabels", "dietLabels", "cautions")
        if not isinstance(data, dict) or not any(data.get(k) for k in keys):
            raise ValueError("No labels")
        return {
            k: [s[:80] for s in data.get(k, []) if isinstance(s, str)][:60]
            for k in keys
        }


class NutritionService:
    def __init__(
        self, client: httpx.AsyncClient, cfg: Settings, labels: Labels | None = None
    ):
        self.client, self.cfg, self.labels = client, cfg, labels
        self.cache = OrderedDict()
        self.locks = [asyncio.Lock() for _ in range(64)]
        self.slots = asyncio.Semaphore(5)
        self.calls = deque()
        self.resume = 0.0

    async def cached(self, key, load):
        async with self.locks[hash(key) % len(self.locks)]:
            if key in self.cache:
                expires, food = self.cache[key]
                if expires > monotonic():
                    self.cache.move_to_end(key)
                    return food
                del self.cache[key]
            async with self.slots:
                value = await load()
            self.cache[key] = (monotonic() + self.cfg.cache_ttl_seconds, value)
            if len(self.cache) > 512:
                self.cache.popitem(last=False)
            return value

    async def fetch(self, path, body=None):
        now = monotonic()
        while self.calls and self.calls[0] <= now - 3600:
            self.calls.popleft()
        if len(self.calls) >= self.cfg.fdc_calls_per_hour:
            self.resume = max(self.resume, self.calls[0] + 3600)
        if self.resume > now:
            raise HTTPException(
                429,
                "Food lookup throttled",
                headers={"Retry-After": str(math.ceil(self.resume - now))},
            )
        self.calls.append(now)
        try:
            # api.data.gov accepts X-Api-Key. Keys never enter USDA URLs.
            r = await self.client.request(
                "POST" if body else "GET",
                FDC + path,
                headers={"X-Api-Key": self.cfg.fdc_api_key.get_secret_value()},
                json=body,
            )
            if r.status_code == 429:
                delay = r.headers.get("Retry-After", "")
                seconds = (
                    min(3600, max(1, int(delay)))
                    if delay.isdigit() and len(delay) < 6
                    else 60
                )
                self.resume = monotonic() + seconds
                raise HTTPException(
                    429,
                    "USDA request limit reached",
                    headers={"Retry-After": str(seconds)},
                )
            if r.status_code == 404:
                raise HTTPException(404, "USDA food not found")
            r.raise_for_status()
            data = r.json()
            if not isinstance(data, dict):
                raise TypeError()
            return data
        except httpx.TimeoutException:
            raise HTTPException(504, "USDA timed out") from None
        except (httpx.HTTPError, ValueError, TypeError):
            raise HTTPException(502, "USDA lookup unavailable") from None

    async def search(self, query):
        term = public_name(query)

        async def load():
            data = await self.fetch(
                "/foods/search",
                {"query": term, "pageSize": 20, "dataType": list(TYPES)},
            )
            try:
                rows = data["foods"]
                if not isinstance(rows, list):
                    raise TypeError()
                return [normalize(row) for row in rows if row.get("dataType") in TYPES]
            except (ValueError, TypeError, KeyError, AttributeError):
                raise HTTPException(502, "Invalid USDA search response") from None

        return await self.cached(("query", term), load)

    async def resolve(self, item):
        if item.fdc_id is None:
            term = public_name(item.name)
            rows = await self.search(term)
            matches = [r for r in rows if r["name"].lower() == term]
            if len(matches) != 1:
                raise HTTPException(
                    409, "No unique exact match. Search and select an FDC ID."
                )
            return await self.by_id(matches[0]["fdc_id"])
        return await self.by_id(item.fdc_id)

    async def by_id(self, fdc_id: int):
        async def load():
            data = await self.fetch(f"/food/{fdc_id}")
            try:
                food = normalize(data)
                if food["fdc_id"] != fdc_id:
                    raise ValueError()
            except (KeyError, TypeError, ValueError, AttributeError):
                raise HTTPException(502, "Invalid USDA food response") from None
            labels = None
            if self.labels:
                try:
                    labels = await self.labels.lookup(food["name"])
                except (httpx.HTTPError, ValueError, TypeError, AttributeError):
                    pass
            return {**food, "labels": labels}

        return await self.cached(("id", fdc_id), load)
