import json
from io import BytesIO
from pathlib import Path

import httpx
import pytest
from docx import Document
from fastapi.testclient import TestClient
from pypdf import PdfReader

from app.main import MIME, create_app
from app.models import DISCLAIMER, SOURCE, TITLE, Settings

ROOT = Path(__file__).resolve().parents[1]
DATA = json.loads((ROOT / "tests/usda.json").read_text())
TOKEN = "s" * 40
AUTH = {"Authorization": "Bearer " + TOKEN}
GEN = "/api/v1/diet-plan/generate"
EXP = "/api/v1/diet-plan/export?format="
SEARCH = "/api/v1/foods/search"


def sample():
    return json.loads((ROOT / "examples/request.json").read_text())


def client(handler, **overrides):
    settings = Settings(
        _env_file=None,
        fdc_api_key="fake-key",
        plan_signing_key="x" * 40,
        service_token=TOKEN,
        auth_mode=overrides.pop("auth_mode", "service"),
        edamam_app_id=overrides.pop("edamam_app_id", ""),
        edamam_app_key=overrides.pop("edamam_app_key", ""),
        **overrides,
    )
    return TestClient(create_app(settings, httpx.MockTransport(handler)), headers=AUTH)


def fixture(req):
    return httpx.Response(200, json=DATA[req.url.path.split("/")[-1]])


def test_calculation_privacy_cache():
    seen = []

    def provider(req):
        seen.append(req)
        return fixture(req)

    with client(provider) as c:
        body = sample()
        result = c.post(GEN, json=body)
        assert result.status_code == 200, result.text
        plan = result.json()["plan"]
        assert plan["bmr_kcal"] == 1623.75 and plan["tdee_kcal"] == 2516.81
        assert plan["meals"][0]["totals"]["calories_kcal"] == 106.8
        assert plan["daily_totals"]["calories_kcal"] == 771.4
        assert plan["allergen_flags"] == [
            {"slot": "snacks", "fdc_id": 170567, "possible_allergens": ["tree nuts"]}
        ]
        body["patient_profile"].update(name="Someone Else", allergies=[])
        assert not c.post(GEN, json=body).json()["plan"]["allergen_flags"]
        assert len(seen) == 4
        for r in seen:
            assert (
                not r.content and not r.url.query and r.url.host == "api.nal.usda.gov"
            )
            assert (
                r.url.path.split("/")[-1] in DATA
                and r.headers["X-Api-Key"] == "fake-key"
            )
            assert "authorization" not in r.headers and "Alex" not in str(r.headers)


@pytest.mark.parametrize("fmt", ["pdf", "docx"])
def test_download(fmt):
    with client(fixture) as c:
        obj = c.post(GEN, json=sample()).json()
        r = c.post(EXP + fmt, json=obj)
        assert r.status_code == 200, r.content[:150]
        assert r.headers["content-type"] == MIME[fmt]
        assert "no-store" in r.headers["cache-control"]
        assert r.headers["content-disposition"].startswith(
            'attachment; filename="nutrition-plan-'
        )
        assert r.headers["content-disposition"].endswith("." + fmt + '"')
        if fmt == "pdf":
            text = " ".join(
                page.extract_text() for page in PdfReader(BytesIO(r.content)).pages
            )
        else:
            doc = Document(BytesIO(r.content))
            text = " ".join(
                p.text for p in [*doc.paragraphs, *doc.sections[0].footer.paragraphs]
            )
            text += " " + " ".join(
                cell.text for t in doc.tables for row in t.rows for cell in row.cells
            )
        for phrase in (
            TITLE,
            SOURCE,
            DISCLAIMER,
            "Alex Example",
            "possible match for tree nuts",
            "771.4",
            "Bananas, raw",
            "2516.81",
        ):
            assert phrase in " ".join(text.split())


def test_rejections():
    with client(lambda r: pytest.fail("Unexpected external request")) as c:
        assert (
            c.get(SEARCH, headers={"authorization": "Bearer wrong"}).status_code == 401
        )
        for q in ("Alex Example", "test@example.org", "MRN 932", "banana for Alex"):
            assert c.get(SEARCH, params={"query": q}).status_code == 422
        bad = sample()
        bad["patient_profile"]["email"] = "test@example.org"
        r = c.post(GEN, json=bad)
        assert r.status_code == 422 and "test@example" not in r.text
        bad = sample()
        bad["meals"][0]["foods"][0]["grams"] = -1
        assert c.post(GEN, json=bad).status_code == 422
        assert c.post(GEN, json={"name": "a" * 1050000}).status_code == 413


def test_search_and_ambiguity():
    def provider(r):
        assert json.loads(r.content)["query"] == "banana"
        return httpx.Response(
            200,
            json={
                "foods": [
                    {
                        "fdcId": 173944,
                        "description": "Bananas, raw",
                        "dataType": "SR Legacy",
                        "foodNutrients": [
                            {"nutrientId": 1008, "value": 89, "unitName": "KCAL"}
                        ],
                    }
                ]
            },
        )

    with client(provider) as c:
        n = c.get(SEARCH, params={"query": "Banana"}).json()["foods"][0]["per_100g"]
        assert n["calories_kcal"] == 89 and n["fat_g"] is None
        b = sample()
        b["meals"][0]["foods"] = [{"name": "banana", "grams": 99}]
        assert c.post(GEN, json=b).status_code == 409


def test_throttle():
    seen = []

    def provider(r):
        seen.append(r)
        return httpx.Response(429, headers={"Retry-After": "120"})

    with client(provider) as c:
        for _ in range(2):
            r = c.post(GEN, json=sample())
            assert r.status_code == 429 and int(r.headers["Retry-After"]) > 0
        assert len(seen) == 1


def test_missing_and_optional_labels():
    def provider(r):
        if r.url.host == "api.edamam.com":
            assert r.url.params["ingr"].startswith("100 g ") and "Alex" not in str(
                r.url
            )
            if "Bananas" in r.url.params["ingr"]:
                return httpx.Response(200, json={"dietLabels": ["LOW_FAT"]})
            return httpx.Response(503)
        if r.url.path.endswith("/173944"):
            d = DATA["173944"]
            return httpx.Response(
                200,
                json={
                    **d,
                    "foodNutrients": [
                        n for n in d["foodNutrients"] if n["nutrient"]["id"] != 1093
                    ],
                },
            )
        return fixture(r)

    with client(provider, edamam_app_id="test", edamam_app_key="secret") as c:
        plan = c.post(GEN, json=sample()).json()["plan"]
        assert plan["daily_totals"]["sodium_mg"] is None
        assert plan["meals"][0]["foods"][0]["labels"]["dietLabels"] == ["LOW_FAT"]
        assert plan["meals"][1]["foods"][0]["label_status"] == "unavailable"


def test_user_binding_and_modification():
    def provider(r):
        if r.url.host == "auth.example.org":
            uid = "1" if r.headers["authorization"] == AUTH["Authorization"] else "2"
            return httpx.Response(200, json={"id": uid * 32})
        return fixture(r)

    with client(
        provider,
        nutrition_gateway_key="f" * 64,
        auth_mode="supabase",
        supabase_url="https://auth.example.org",
        supabase_anon_key="public",
    ) as c:
        assert c.post(GEN, json=sample()).status_code == 401
        c.headers["X-Nutrition-Gateway"] = "f" * 64
        obj = c.post(GEN, json=sample()).json()
        assert (
            c.post(
                EXP + "pdf", json=obj, headers={"authorization": "Bearer other"}
            ).status_code
            == 403
        )
        obj["plan"]["daily_totals"]["protein_g"] = 123456
        assert c.post(EXP + "pdf", json=obj).status_code == 403


def test_expiry(monkeypatch):
    from app import main

    with client(fixture) as c:
        obj = c.post(GEN, json=sample()).json()
        monkeypatch.setattr(main.time, "time", lambda: obj["plan"]["expires_at"] + 1)
        assert c.post(EXP + "pdf", json=obj).status_code == 410


def test_exact_name_and_female_equation():
    def provider(r):
        if r.method == "POST":
            return httpx.Response(200, json={"foods": [DATA["173944"]]})
        return fixture(r)

    with client(provider) as c:
        body = sample()
        body["patient_profile"].update(gender="female")
        body["meals"][0]["foods"] = [{"name": "bananas, raw", "grams": 120}]
        plan = c.post(GEN, json=body).json()["plan"]
        assert plan["bmr_kcal"] == 1457.75
        assert plan["meals"][0]["foods"][0]["fdc_id"] == 173944


def test_cache_ttl(monkeypatch):
    from app import foods

    seen = []
    clock = [0]
    monkeypatch.setattr(foods, "monotonic", lambda: clock[0])

    def provider(r):
        seen.append(r)
        return fixture(r)

    with client(provider, cache_ttl_seconds=10) as c:
        for moment in (0, 9, 11):
            clock[0] = moment
            assert c.post(GEN, json=sample()).status_code == 200
        assert len(seen) == 8
