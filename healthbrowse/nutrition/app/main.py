import asyncio
import hmac
import json
import logging
import time
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

import httpx
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.concurrency import run_in_threadpool

from .calculator import calculate
from .foods import NAMES, Edamam, NutritionService
from .models import PlanRequest, Settings, SignedPlan
from .reports import render

MIME = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}
LIMIT = 1024 * 1024


def sign(cfg, subject, plan):
    # Normalize whole numbers so browser JSON.stringify can round-trip the plan.
    def canonical(v):
        if isinstance(v, dict):
            return {k: canonical(x) for k, x in v.items()}
        if isinstance(v, list):
            return [canonical(x) for x in v]
        if isinstance(v, float) and v.is_integer():
            return int(v)
        return v

    payload = json.dumps(
        ["diet-v1", subject, canonical(plan)],
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    )
    return hmac.digest(
        cfg.plan_signing_key.get_secret_value().encode(), payload.encode(), "sha256"
    ).hex()


async def identity(request, cfg):
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if (
        scheme.lower() != "bearer"
        or not token
        or not token.isprintable()
        or not token.isascii()
        or len(token) > 8192
    ):
        return None
    if cfg.auth_mode == "service":
        return (
            "service"
            if hmac.compare_digest(token, cfg.service_token.get_secret_value())
            else None
        )
    try:
        async with httpx.AsyncClient(
            transport=request.app.state.transport, trust_env=False, timeout=5
        ) as client:
            result = await client.get(
                cfg.supabase_url + "/auth/v1/user",
                headers={
                    "apikey": cfg.supabase_anon_key.get_secret_value(),
                    "Authorization": "Bearer " + token,
                },
            )
        if result.status_code in (400, 401, 403):
            return None
        result.raise_for_status()
        return str(UUID(result.json()["id"]))
    except (httpx.HTTPError, ValueError, KeyError, AttributeError, TypeError):
        raise HTTPException(503, "Authentication unavailable") from None


def create_app(config=None, transport=None):
    @asynccontextmanager
    async def lifespan(app):
        cfg = config or Settings()
        app.state.cfg = cfg
        app.state.transport = transport
        app.state.renders = asyncio.Semaphore(2)
        for logger in ("httpx", "httpcore", "weasyprint"):
            logging.getLogger(logger).setLevel(logging.ERROR)
        async with httpx.AsyncClient(
            transport=transport, trust_env=False, timeout=12
        ) as client:
            labels = Edamam(client, cfg) if cfg.edamam_app_id else None
            app.state.foods = NutritionService(client, cfg, labels)
            yield

    app = FastAPI(
        title="HealthBrowse Nutrition",
        version="1.0.0",
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
    )

    @app.exception_handler(RequestValidationError)
    async def invalid(request, exc):
        fields = {
            "age",
            "gender",
            "name",
            "height_cm",
            "weight_kg",
            "activity_level",
            "meal",
            "slot",
            "grams",
            "foods",
            "fdc_id",
            "patient_profile",
            "meals",
            "allergies",
            "medical_conditions",
            "dietary_preference",
            "format",
            "query",
            "equation_sex",
            "plan",
            "signature",
        }
        return JSONResponse(
            {
                "detail": "Invalid input",
                "fields": [
                    [k for k in e["loc"] if isinstance(k, int) or k in fields]
                    for e in exc.errors()[:12]
                ],
            },
            422,
        )

    async def guarded(request, call_next):
        if request.url.path != "/healthz":
            cfg = app.state.cfg
            gateway = request.headers.get("x-nutrition-gateway", "")
            if cfg.auth_mode == "supabase" and (
                not gateway.isascii()
                or not hmac.compare_digest(
                    gateway, cfg.nutrition_gateway_key.get_secret_value()
                )
            ):
                return JSONResponse({"detail": "Gateway authentication required"}, 401)
            subject = await identity(request, cfg)
            if not subject:
                return JSONResponse(
                    {"detail": "Authentication required"},
                    401,
                    {"WWW-Authenticate": "Bearer"},
                )
            request.state.subject = subject
        if request.method == "POST":
            if (
                request.headers.get("content-type", "").split(";")[0].strip().lower()
                != "application/json"
            ):
                return JSONResponse({"detail": "Expected application/json"}, 415)
            data = bytearray()
            async for chunk in request.stream():
                if len(data) + len(chunk) > LIMIT:
                    return JSONResponse({"detail": "Payload too large"}, 413)
                data.extend(chunk)
            # Starlette replays a buffered request body for downstream model validation.
            request._body = bytes(data)
            try:
                json.loads(data)
            except (ValueError, RecursionError):
                return JSONResponse({"detail": "Invalid JSON"}, 400)
        return await call_next(request)

    @app.middleware("http")
    async def protect(request: Request, call_next):
        try:
            response = await guarded(request, call_next)
        except HTTPException as exc:
            response = JSONResponse(
                {"detail": exc.detail}, exc.status_code, headers=exc.headers
            )
        except Exception as exc:  # noqa: BLE001 - redact unexpected errors at the HTTP boundary
            logging.getLogger("nutrition").error(
                "Request failed (%s)", type(exc).__name__
            )
            response = JSONResponse({"detail": "Request failed"}, 500)
        response.headers.update(
            {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
        )
        return response

    @app.get("/healthz")
    async def health():
        return {"status": "ok"}

    @app.get("/api/v1/foods/catalog")
    async def catalog():
        return sorted(NAMES)

    @app.get("/api/v1/foods/search")
    async def search(query: str = Query(min_length=1, max_length=80)):
        try:
            async with asyncio.timeout(25):
                return {"foods": await app.state.foods.search(query)}
        except TimeoutError:
            raise HTTPException(504, "Search timed out") from None

    @app.post("/api/v1/diet-plan/generate", response_model=SignedPlan)
    async def generate(body: PlanRequest, request: Request):
        try:
            async with asyncio.timeout(45):
                plan = await calculate(body, app.state.foods)
        except TimeoutError:
            raise HTTPException(504, "Plan lookup timed out") from None
        now = int(time.time())
        plan.update(generated_at=now, expires_at=now + 3600)
        return SignedPlan(
            plan=plan, signature=sign(app.state.cfg, request.state.subject, plan)
        )

    @app.post("/api/v1/diet-plan/export", response_class=StreamingResponse)
    async def export(
        body: SignedPlan, request: Request, format: Literal["pdf", "docx"]
    ):
        try:
            expected = sign(app.state.cfg, request.state.subject, body.plan)
        except (RecursionError, ValueError, OverflowError):
            raise HTTPException(422, "Invalid plan") from None
        if not hmac.compare_digest(body.signature, expected):
            raise HTTPException(403, "Plan verification failed")
        if time.time() >= body.plan["expires_at"]:
            raise HTTPException(410, "Generate a new plan")
        day = datetime.now(UTC).date().isoformat()
        async with app.state.renders:
            content = await run_in_threadpool(render, body.plan, format)
        return StreamingResponse(
            (content[i : i + 65536] for i in range(0, len(content), 65536)),
            media_type=MIME[format],
            headers={
                "Content-Disposition": f'attachment; filename="nutrition-plan-{day}.{format}"'
            },
        )

    return app


app = create_app()
