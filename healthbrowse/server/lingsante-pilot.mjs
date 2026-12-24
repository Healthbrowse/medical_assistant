// Only these synthetic fixtures may leave the Worker. Never forward client data.
const report = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAiYAAACCCAMAAABFAvOlAAAABlBMVEX///8AAABVwtN+AAAFZElEQVR42u2c25biKhQAw///9MxDa9g3ILijoFUPZ9kJYV+oBttZx+MAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgFHKf+4afUu2K7VjJ8rJ5NN3jb6l1tzypwpU8Yrgk+0ZyPlKiqrG1NGZdXkXE8q/GjUMaVNYVZOpFL9Hk+wVGmyHiLiLJs+XUw9d0eQzhYmLCeW/VutjSGklsxhzmX2NJump9SeUm8gCjZoqq77w91pvieJHd79sjlZjio5uH9X3ZIbhKe/P310Y/aCcqpOS81zYca/4j0jQp7nzOZqon93DvTPaGWOXqNgh3Ug5mpTWpEcjnpwwSGBTTVrbyeNVoxm9xSvO6FYXIwHjNIIhE+9NnIJslJGU/GlsCrtpIvPzNTEv6uf9m48rjia1VCYb1bR6mk4+pcSLoNaoUX6rsCCee0dXZNKK7yyHvxmIF/aWuxrVTXkv0CTKxvTQTKO98YSc+IM4yMXpzNHtTKjrppr4B7xI+5omtg92dNgRb0nCadrzjmkSHX/VlSFNVAZjMuhNfGlNzMeCutTrmsjWT2vSmSZHk+anon75Y5rE/rnZLG9J1RtVsdOdL9RElm/W18hx/LAm6qgPf4kuHTqmAdc06UyTqYl6p/yY3+Qk52lqEsfxMtzFEn3K/JomZtJXd5Nel79Ck5YJaPJrmqhE5RuDsLDRm6YD4Zh4aNxfcUrOaWLLn9RED45X3SR9tMcvgVKjbtkrmoi+Bpo8xvjp+NPIh+UpeUxposu3q9jRxE+peE+FTdxCkwpx2e+leMrdQ/WM3mgnpu5WOE0YyH9czd8rvzGpr4lJyc/Njen2e0F8S3qayD8Hepp4o1M0MbPYGi5pEmevn35Fk8O5vrgl0YIFNYxpYhrhjQ5/24uXmm784U9yWROv/OeP1zTpNcGJGdW9DSumnZFTclkrtumdrFg/mqzGkuWjyVIEB+rHQZOlWNQSNFmLRS1BE3gXLCsAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAsBP8b0yBf0yjv+0Juqb5o0pKPvxIlyOCeTs436vFtKgsb9V2atOZPjj2cYL9haKIDvVGT8KusVtRk9fPJfCXUXZromEnJmy/SiiKUesnevSDNkAVN4piZBZw/xBnKKrOizyTp39xUE71B1zu2HFTftWODkKkF+JejcXknnpraHmtnu87Lpjnn5bSmpFOn7L222hTVl0P3oaNJ8qa/qCb1938W3bs9NdHfX6lLPuSFZ0nh4JYmyZYccZQgblYC45qYb7N2dpxNNPnLtCqs0d3q90I0QewurYDZBYxctQv0cmAVrLgvZDr1KzHPNprUxqgBqoznyKcdcnDHkvs1CS/mWRJo4l9pnXj7aHKI/9gPNXUZ/s561hyXnG6JG6uEF9fTpOyliXzbYdvqaWIG9naTfEvC48UNff+h41+xzTL576mJ6aqjifxpQJMbLGm9WQ3GJSUxp4k5+rw9eT2qhRUrLMTRZdjdxJ3UDXa7JkGQVTRRnpStNYkrFpUGBQYl32GJidW1xPlMZTawmntMk7OB4s4WmhxzmgSnarxS+Z1Qk5aGotXr1MDXNRGNbvVsFYKC+pocDU/CNwc3NELOGge549Bx/sWi2VXn8c00sdmHPZDvew+xNlqyRqQ7CnAscQvJ1KRc0sT5iPLW9iQRaNL/S+fQnlSDvZKLJil5k6SKIDTJDN5qkadJqfbgulNufzLyy+QVTZ6e7KBJ+of1VzQ5/zb8Mk1EYXqgGiSK9Ca1bfiAJtkf1p8fH01qIhu1tibwSTACBsASGABNAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA4Nf4B9HnFfPn9mCGAAAAAElFTkSuQmCC';
const fixtures = new Map([
  ['/api/evaluation/lingsante/evidence', {
    input: 'Synthetic evidence only. [A] Trial enrolled adults only. [B] Report lists no pediatric outcomes. Can efficacy in children be established? Return only INSUFFICIENT [A] [B] or ESTABLISHED [A] [B].',
    expected: 'INSUFFICIENT [A] [B]'
  }],
  ['/api/evaluation/lingsante/clarify', {
    input: 'Synthetic comparison. Previous Marker Z was 12 units/L. Current Marker Z is 14 with no units recorded. Before comparing, what field needs clarification? Reply with the field name only.',
    expected: 'units'
  }],
  ['/api/evaluation/lingsante/report', {
    vision: true,
    input: [{type:'text',text:'Transcribe only the numeric Marker Z result and its units, separated by a space.'},
      {type:'image_url',image_url:{url:report}}],
    expected: '12.8 units/L'
  }]
]);

async function authorized(request, secret) {
  if(typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) return false;
  const token = request.headers.get('Authorization') || '';
  if(!/^Bearer [a-f0-9]{64}$/.test(token)) return false;
  const hash = value => crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  const a = new Uint8Array(await hash(token.slice(7)));
  const b = new Uint8Array(await hash(secret));
  let diff = 0;
  for(let i=0;i<a.length;i++) diff |= a[i]^b[i];
  return diff === 0;
}

export async function lingSantePilot(request,env,headers={},send=fetch) {
  const reply = (status,data) => Response.json(data,{status,headers:{...headers,'Cache-Control':'private, no-store'}});
  const url = new URL(request.url);
  const fixture = fixtures.get(url.pathname);
  if(!fixture || env.HEALTHBROWSE_ENV !== 'staging' || env.LINGSANTE_PILOT !== 'enabled' ||
     String(env.HOSPITAL_PILOT) === 'true' || !await authorized(request,env.LINGSANTE_OPERATOR_TOKEN))
    return reply(404,{error:'Unavailable'});
  if(request.method !== 'POST') return reply(405,{error:'POST required'});
  if(url.search || request.body !== null) return reply(400,{error:'No input accepted'});
  const model = fixture.vision ? env.LINGSANTE_AIR_VL_MODEL : env.LINGSANTE_FLASH_MODEL;
  const family = fixture.vision ? 'lingsante-3.1-air-vl' : 'lingsante-3.1-flash';
  const key = env.LINGSANTE_API_KEY;
  if(typeof key !== 'string' || !key.trim() || key === env.LINGSANTE_OPERATOR_TOKEN ||
     typeof model !== 'string' || !/^(?:[\w.-]+\/)?[\w.-]+$/.test(model) ||
     model.split('/').pop().toLowerCase() !== family)
    return reply(503,{error:'Provider configuration incomplete'});

  const start = Date.now();
  const signal = AbortSignal.timeout(25000);
  try {
    const response = await send('https://maas-api.computrix.ai/v1/chat/completions',{
      method:'POST',redirect:'error',signal,
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({model,stream:false,max_tokens:1024,messages:[{role:'user',content:fixture.input}]})
    });
    if(!response.ok) return reply(502,{error:'Provider rejected request',upstreamStatus:response.status});
    const result = await response.json();
    const choice = result?.choices?.[0];
    const answer = choice?.message?.content;
    if(result?.model !== model || choice?.finish_reason !== 'stop' || typeof answer !== 'string' || !answer.trim())
      return reply(502,{error:'Unverified or incomplete model response'});
    // Never expose model text, reasoning or upstream error bodies.
    return reply(200,{synthetic:true,model,elapsedMs:Date.now()-start,
      exactMatch:answer.trim().toLowerCase() === fixture.expected.toLowerCase()});
  } catch {
    return reply(signal.aborted ? 504 : 502,{error:'Provider request failed'});
  }
}
