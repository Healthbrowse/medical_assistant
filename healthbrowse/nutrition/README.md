# HealthBrowse AI · Nutrition API

HealthBrowse exposes the four /api/v1 routes below through worker/routes.mjs and server/nutrition-api.mjs. The Node server also uses this router. The Worker can run independently or delegate to a separately deployed FastAPI container. These routes require a signed-in General or Clinician user and are disabled in hospital pilot mode. No frontend or database changes are required.

## Default Worker deployment

Leave both NUTRITION_ORIGIN and NUTRITION_GATEWAY_KEY unset to use the built-in Worker path with HealthBrowse Supabase and D1. Users must sign in. A partial gateway configuration fails closed. A configured service outage never silently switches data sources.

The embedded implementation searches 7,793 foods from [USDA SR Legacy April 2018](https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip). It makes no external food requests. It excludes newer Foundation records and Edamam labels. Source edition is shown in results and both reports. Use DOCX for Unicode outside the embedded PDF character set. Supply PLAN_SIGNING_KEY through a Worker secret for managed rotation. Otherwise the first authenticated plan creates a single random signing secret in D1 table nutrition_signing. No patient records are stored there. Protect database backups as secrets. A key change or switching backends requires regenerating plans.

To rebuild the embedded index from healthbrowse with the nutrition dependencies installed run `python nutrition/build_snapshot.py /path/to/FoodData_Central_sr_legacy_food_csv_2018-04.zip`. The script checks the archive digest and uses the FastAPI nutrient normalizer. Test with `node --test tests/nutrition*.test.mjs`. This includes Miniflare with an empty local D1 and mocked authentication. For an actual deployment use the curl commands below with a signed-in user's access token and the HealthBrowse origin. Never use a service secret in a browser.

## Optional live USDA and Edamam service

1. Copy nutrition/.env.example to nutrition/.env. Configure AUTH_MODE=supabase, SUPABASE_URL and SUPABASE_ANON_KEY for the same project used by HealthBrowse. Set FDC_API_KEY and a private PLAN_SIGNING_KEY only in this service.
2. Generate an independent 64-character lowercase hex NUTRITION_GATEWAY_KEY with Python secrets.token_hex(32). Set it in the HealthBrowse server environment and on the nutrition service. Keep credentials out of browser configuration.
3. For local Compose put NUTRITION_GATEWAY_KEY in healthbrowse/.env. From healthbrowse run `docker compose -f compose.yaml -f compose.nutrition.yaml up --build`. The override supplies the key and private address to the containers. Only the HealthBrowse port is published. For the curl examples below use your signed-in HealthBrowse access token instead of SERVICE_TOKEN.
4. For a hosted installation deploy nutrition/Dockerfile from the nutrition context behind TLS. Set NUTRITION_ORIGIN on the Worker to the trusted service HTTPS origin without a path or trailing slash. Leave NUTRITION_LOCAL_COMPOSE unset. The Worker sends the user bearer token and the gateway credential exclusively to this operator-controlled origin. Incomplete gateway settings return 503. The existing Worker deployment alone does not provision Python or secrets.
5. From healthbrowse run `node --test tests/nutrition-api.test.mjs` for gateway coverage. Run the Python tests below separately. For standalone local testing only, use service mode as described below.

## Layout

| Path | Purpose |
| --- | --- |
| app/main.py | REST routes, authentication, payload limits, signing, streaming |
| app/models.py | Settings, Pydantic request validation, shared constants |
| app/foods.py | USDA normalization, request budget, cache and optional Edamam adapter |
| app/ingredients.txt | Reviewed names allowed for external search |
| app/calculator.py | Energy estimates, portion scaling, daily and meal totals, allergen screening |
| app/reports.py, app/report.html | Shared report rows, python-docx and Jinja2/WeasyPrint |
| examples/ | Synthetic request and two example reports with an intentional allergen conflict |
| tests/ | Offline tests and selected nutrient fields from four USDA detail responses |
| requirements.txt, requirements-dev.txt | Python dependencies for serving and testing |
| Dockerfile, .dockerignore, .env.example, .gitignore | Container and local configuration |

## Start in VS Code

Open the repository in VS Code. In a Bash or WSL terminal run the following from the repository root. Use the container on Windows to supply WeasyPrint's native libraries.

```bash
cd healthbrowse/nutrition
umask 077
cp -n .env.example .env
python -c 'import secrets; print(secrets.token_hex(32)); print(secrets.token_hex(32))'
```

Place the two distinct random strings in PLAN_SIGNING_KEY and SERVICE_TOKEN in the local .env file. Enter a [FoodData Central API key](https://fdc.nal.usda.gov/api-guide/) in FDC_API_KEY. Keep AUTH_MODE=service for the local example. Leave Edamam blank. Keep the file private and outside version control.

```bash
docker build -t healthbrowse-nutrition .
docker run --rm --env-file .env -p 127.0.0.1:8080:8080 healthbrowse-nutrition
```

For native development use Python 3.12 with the [WeasyPrint system libraries](https://doc.courtbouillon.org/weasyprint/stable/first_steps.html) and DejaVu fonts installed. Select .venv/bin/python in VS Code.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
python -m pytest -q
python -m uvicorn app.main:app --host 127.0.0.1 --port 8080 --no-access-log --limit-concurrency 32
```

## Test with curl

In a second Bash terminal from healthbrowse/nutrition, paste the local SERVICE_TOKEN when prompted. Use only the synthetic fixture for this disk-based demonstration. The example deliberately includes almonds and a reported tree nut allergy to exercise the warning. It is an incomplete food log, unsuitable as a diet recommendation.

```bash
umask 077
read -rsp "Local service token " TOKEN
echo
BASE=http://127.0.0.1:8080/api/v1
AUTH="Authorization: Bearer $TOKEN"
curl -fsS http://127.0.0.1:8080/healthz
curl -fsS -H "$AUTH" "$BASE/foods/catalog"
curl -fsS -H "$AUTH" --get --data-urlencode 'query=banana' "$BASE/foods/search"
curl -fsS -H "$AUTH" -H 'Content-Type: application/json' \
  --data-binary @examples/request.json "$BASE/diet-plan/generate" -o plan.json
curl -fsS -H "$AUTH" -H 'Content-Type: application/json' \
  --data-binary @plan.json "$BASE/diet-plan/export?format=pdf" -o nutrition-plan.pdf
curl -fsS -H "$AUTH" -H 'Content-Type: application/json' \
  --data-binary @plan.json "$BASE/diet-plan/export?format=docx" -o nutrition-plan.docx
unset TOKEN AUTH
```

GET /openapi.json requires authentication. The health endpoint checks process availability only. The clients above save their downloads locally. The server renders in memory and stores no patient file or plan. Send the full generate response unchanged for export within one hour. The response contains readable health information. Its signature protects integrity only. Recalculate after edits. Attachment filenames use the export date in UTC.

## Interpretation and boundaries

- Search returns up to 20 USDA generic foods. Select the correct preparation and weight as eaten. Use either `{"fdc_id":173944,"grams":120}` or `{"name":"bananas, raw","grams":120}`. A name requires one exact match among the returned results. A 409 requires explicit ID selection. Only approved terms in app/ingredients.txt and numeric food IDs are accepted. Never enter identifying information in query or food ID fields. Extend the catalog with reviewed food names only.
- Foundation, SR Legacy and Survey (FNDDS) data are normalized per 100 g using USDA nutrient IDs and units. Branded products are excluded. Missing measurements yield null and make the corresponding total unavailable. Rounding occurs after summation. Reports show N/A for missing data. See [USDA documentation](https://fdc.nal.usda.gov/data-documentation/).
- Supply 1–4 unique meal slots with up to 8 items each and 16 total. This version calculates the submitted portions. It does not prescribe meals, set disease-specific macro targets or enforce dietary preferences.
- The BMR field estimates resting energy with the [Mifflin-St Jeor equation](https://pubmed.ncbi.nlm.nih.gov/2305711/). The service limits ages to 19–78. Formula in kcal/day is 10 × kg + 6.25 × cm − 5 × years plus 5 for male or minus 161 for female. Set equation_sex explicitly when gender does not specify a formula coefficient. The TDEE target is an estimated maintenance value. Heuristic factors are sedentary 1.2, light 1.375, moderate 1.55, active 1.725 and very_active 1.9. Require clinical review for special circumstances including pregnancy, lactation and complex illness.
- Allergy matching uses food words, limited English synonyms and optional positive cautions. It can miss allergens or overflag foods. Check actual ingredients, packaging and cross-contact independently. The API always requires review. Configure both EDAMAM_APP_ID and EDAMAM_APP_KEY only after confirming [Edamam](https://developer.edamam.com/edamam-docs-nutrition-data-api) attribution, caching, export and usage rights. Only USDA descriptions with a fixed 100 g quantity go to Edamam. If unavailable, labels are null and label_status reports unavailable. USDA remains the sole nutrient source.
- Errors include 401 for authentication, 403 for an invalid signature or user, 404 for unknown food, 410 for expiry, 413 for requests above 1 MiB, 422 for validation, 429 with Retry-After for throttling and 502–504 for upstream issues. Authentication and external provider failures do not return provider bodies.

## HealthBrowse deployment checklist

1. Run behind TLS with an authenticated gateway, per-user quotas, request and render timeouts, CPU and memory limits. Restrict outbound traffic to the configured providers. Use a secret manager and keep PLAN_SIGNING_KEY consistent across replicas. Rotating it invalidates existing signatures.
2. For per-user export binding set AUTH_MODE=supabase, SUPABASE_URL to the HTTPS project origin without a trailing slash and SUPABASE_ANON_KEY to its public key. Forward the user's Bearer access token. The service verifies it against /auth/v1/user. Never expose SERVICE_TOKEN to a browser. Service mode shares one identity and requires the calling backend to enforce ownership and role permissions.
3. Disable request body, query string, response, authorization and outbound URL logging in proxies and tracing. Use aggregate metrics. Keep patient data out of analytics and client persistence. Verify privacy obligations, access controls and clinical sign-off before real patient use.
4. The cache holds up to 512 food-only entries per process, with a default TTL of 3600 seconds. Concurrent duplicate lookups share a lock. Configure FDC_CALLS_PER_HOUR across replicas within the provider quota or add a shared limiter. A 429 pauses new lookups while cached data remains usable.
5. Run the offline tests, then smoke-test with synthetic data and your own credentials in an isolated environment. Confirm correct fonts for supported languages and review both documents. The built-in routes are enabled on authenticated Worker deployments with D1.
