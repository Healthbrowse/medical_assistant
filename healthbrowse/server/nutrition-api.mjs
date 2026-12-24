import {localNutrition} from './nutrition-local.mjs';
// Same-origin facade. The private FastAPI service verifies the HealthBrowse
// Supabase access token and binds each signed plan to that user's UUID.
const endpoints = new Map([
  ['/api/v1/foods/catalog', 'GET'],
  ['/api/v1/foods/search', 'GET'],
  ['/api/v1/diet-plan/generate', 'POST'],
  ['/api/v1/diet-plan/export', 'POST']
]);
const limit = 1024 * 1024;
const types = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};

async function readLimited(request) {
  if (Number(request.headers.get('content-length')) > limit) return null;
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = [];
  let length = 0;
  for (;;) {
    const {value, done} = await reader.read();
    if (done) return new Blob(chunks).arrayBuffer();
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

export async function nutritionAPI(request, env, baseHeaders = {}, send = fetch) {
  const {pathname, searchParams} = new URL(request.url);
  const headers = {...baseHeaders, 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff'};
  const error = (status, detail) => Response.json({detail}, {status, headers});
  if (!endpoints.has(pathname)) return error(404, 'Unknown nutrition endpoint.');
  if (request.method !== endpoints.get(pathname)) return error(405, 'Unsupported method.');
  if (env.HOSPITAL_PILOT === 'true') return error(403, 'Nutrition is disabled in pilot mode.');
  const bearer = request.headers.get('authorization') || '';
  if (!/^Bearer [^\s]+$/i.test(bearer) || bearer.length > 8200) return error(401, 'Sign in to HealthBrowse.');
  const origin = env.NUTRITION_ORIGIN || '';
  const key = env.NUTRITION_GATEWAY_KEY || '';
  const local = origin === 'http://nutrition:8080' && env.NUTRITION_LOCAL_COMPOSE === 'true' && !request.cf;
  const embedded = !origin && !key && (env.DB || env.PLAN_SIGNING_KEY);
  if (!embedded && ((!local && !/^https:\/\/[a-z0-9.-]+$/i.test(origin)) || !/^[a-f0-9]{64}$/.test(key)))
    return error(503, 'Nutrition service is not configured.');
  const target = new URL(pathname, origin || 'https://local.invalid');
  const field = pathname.endsWith('/search') ? 'query' : pathname.endsWith('/export') ? 'format' : null;
  if (searchParams.size !== (field ? 1 : 0) || (field && !searchParams.has(field)))
    return error(422, 'Check nutrition request parameters.');
  const format = searchParams.get('format');
  if (field === 'format' && !Object.hasOwn(types, format)) return error(422, 'Choose pdf or docx.');
  if (field === 'query' && !/^[a-z, ]{1,80}$/i.test(searchParams.get('query')))
    return error(422, 'Choose a catalog food.');
  if (field) target.searchParams.set(field, searchParams.get(field));
  const outgoing = {Authorization:bearer, 'X-Nutrition-Gateway':key};
  let body;
  try {
    if (request.method === 'POST') {
      if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
        return error(415, 'Expected JSON.');
      body = await readLimited(request);
      if (!body) return error(413, 'Plan exceeds 1 MiB.');
      outgoing['Content-Type'] = 'application/json';
    }
    if (embedded) return localNutrition(env,bearer,pathname,searchParams,body,headers,send);
    const response = await send(target.href, {
      method:request.method, headers:outgoing, body, redirect:'manual',
      signal:AbortSignal.timeout(55000)
    });
    const type = response.headers.get('content-type')?.split(';')[0];
    if (response.status >= 500 || response.status < 200 || (response.status >= 300 && response.status < 400))
      return error(response.status === 504 ? 504 : 503, 'Nutrition service unavailable.');
    if (response.ok && format) {
      const filename = response.headers.get('content-disposition') || '';
      if (type !== types[format] || !/^attachment; filename="nutrition-plan-\d{4}-\d{2}-\d{2}\.(pdf|docx)"$/.test(filename)
          || !filename.endsWith('.'+format+'"')) return error(502, 'Invalid document response.');
      headers['Content-Disposition'] = filename;
    } else if (type !== 'application/json') return error(502, 'Invalid nutrition response.');
    const retry = response.headers.get('retry-after');
    if (response.status === 429 && /^\d{1,5}$/.test(retry)) headers['Retry-After'] = retry;
    return new Response(response.body, {status:response.status, headers:{...headers, 'Content-Type':type}});
  } catch (e) {
    return error(e.name === 'TimeoutError' ? 504 : 503, 'Nutrition service unavailable.');
  }
}
