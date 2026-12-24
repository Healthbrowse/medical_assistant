// Self-contained Worker path when the optional private service is absent.
import {resolveAuthConfig} from './auth-config.mjs';
import {compressed, fields, names} from './usda-snapshot.mjs';
import {nutritionDocument} from './nutrition-reports.mjs';

const encoder=new TextEncoder();
const source='Nutrition data sourced from USDA FoodData Central';
const edition='SR Legacy, April 2018 (local snapshot)';
const disclaimer='For informational and clinical reference purposes; consult a registered dietitian or physician before making medical dietary changes';
const factors={sedentary:1.2,light:1.375,moderate:1.55,active:1.725,very_active:1.9};
const groups=[
 'milk dairy cheese whey casein yogurt butter cream paneer ghee curd buttermilk',
 'soy soya soybean soybeans tofu tempeh edamame','egg eggs albumen',
 'nut nuts almond almonds walnut walnuts cashew cashews hazelnut hazelnuts pistachio pistachios pecan pecans macadamia',
 'peanut peanuts groundnut groundnuts nuts nut','fish salmon tuna sardine sardines cod trout tilapia',
 'shellfish prawn prawns shrimp crab lobster mollusk clam oyster',
 'gluten wheat barley rye spelt semolina','sesame tahini'
].map(s=>s.split(' '));
let index;
async function loadDatabase(){
  if(!index){
    const bytes=Uint8Array.from(atob(compressed),c=>c.charCodeAt(0));
    const stream=new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
    const rows=await new Response(stream).json();
    index=new Map(rows.map(row=>[row[0],row]));
  }
  return index;
}
class Problem extends Error {
  constructor(status,message){super(message);this.status=status}
}
function check(condition,message='Invalid nutrition request.',status=422){
  if(!condition)throw new Problem(status,message);
}
function shape(value,allowed){
  check(value && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).every(k=>allowed.includes(k)));
}
function text(value){
  check(typeof value==='string' && value.trim() && value.length<=80 &&
    !/[\p{Cc}\p{Cs}<>\u202a-\u202e\u2066-\u2069\ufffe\uffff]/u.test(value));
  return value.trim();
}
function number(n,min,max){
  check(Number.isFinite(n)&&n>=min&&n<=max);
  return n;
}
function list(value,max){
  check(Array.isArray(value)&&value.length<=max);
  return value.map(text);
}
function profile(p){
  shape(p,['name','age','gender','equation_sex','weight_kg','height_cm','activity_level','medical_conditions','allergies','dietary_preference']);
  const gender=text(p.gender),sex=p.equation_sex??gender.toLowerCase();
  check(Number.isInteger(p.age)&&['male','female'].includes(sex)&&typeof p.activity_level==='string'&&Object.hasOwn(factors,p.activity_level));
  return {name:text(p.name),age:number(p.age,19,78),gender,equation_sex:sex,activity_level:p.activity_level,
    height_cm:number(p.height_cm,90,250),weight_kg:number(p.weight_kg,20,400),
    medical_conditions:list(p.medical_conditions??[],10),allergies:list(p.allergies??[],12),
    dietary_preference:text(p.dietary_preference??'unspecified')};
}
function term(value){
  const key=text(value).toLowerCase().replace(/\s+/g,' ');
  check(names.includes(key),'Choose a catalog ingredient or USDA FDC ID.');
  return key;
}
function nutrients(fn){return Object.fromEntries(fields.map((k,i)=>[k,fn(k,i)]))}
function food([fdc_id,name,...values]){
  return {fdc_id,name,data_type:'SR Legacy',per_100g:nutrients((k,i)=>values[i]),
    source_url:'https://fdc.nal.usda.gov/food-details/'+fdc_id+'/nutrients'};
}
function search(query){
  const q=term(query),parts=q.split(/[ ,]+/).filter(Boolean);
  const matches=[];
  for(const row of index.values()){
    const name=row[1].toLowerCase();
    if(parts.every(p=>name.includes(p)))matches.push([name===q?0:name.startsWith(q)?1:2,row]);
  }
  return matches.sort((a,b)=>a[0]-b[0]||a[1][1].length-b[1][1].length).slice(0,20).map(([,row])=>food(row));
}
function resolve(item){
  shape(item,['fdc_id','name','grams']);
  check((item.fdc_id!=null)!==(item.name!=null));
  if(item.fdc_id!=null){
    check(Number.isInteger(item.fdc_id));
    const row=index.get(item.fdc_id);
    check(row,'Food unavailable in the USDA snapshot.',404);
    return food(row);
  }
  const key=term(item.name);
  const matches=search(key).filter(f=>f.name.toLowerCase()===key);
  check(matches.length===1,'Select an explicit FDC ID from search.',409);
  return matches[0];
}
function flags(allergies,name){
  const tokens=s=>s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
  const words=new Set(tokens(name));
  return allergies.filter(a=>tokens(a).some(t=>words.has(t)||groups.some(g=>g.includes(t)&&g.some(w=>words.has(w)))));
}
const round=(n,d=4)=>n===null?null:Number(n.toFixed(d));
function sum(rows){
  return nutrients(k=>rows.some(r=>r[k]===null)?null:round(rows.reduce((s,r)=>s+r[k],0)));
}
function calculate(input){
  shape(input,['patient_profile','meals']);
  const p=profile(input.patient_profile);
  const bmr=10*p.weight_kg+6.25*p.height_cm-5*p.age+(p.equation_sex==='male'?5:-161);
  check(bmr>0&&Array.isArray(input.meals)&&input.meals.length>0&&input.meals.length<=4);
  const daily=[],allergen_flags=[],seen=new Set();
  const meals=input.meals.map(m=>{
    shape(m,['slot','foods']);
    const slot=m.slot,rows=[];
    check(['breakfast','lunch','dinner','snacks'].includes(slot)&&!seen.has(slot));
    seen.add(slot);
    check(Array.isArray(m.foods)&&m.foods.length>0&&m.foods.length<=8&&daily.length+m.foods.length<=16);
    const foods=m.foods.map(item=>{
      const record=resolve(item),grams=number(item.grams,Number.MIN_VALUE,3000);
      const raw=nutrients(k=>record.per_100g[k]===null?null:record.per_100g[k]*grams/100);
      daily.push(raw);rows.push(raw);
      const possible_allergens=flags(p.allergies,record.name);
      if(possible_allergens.length)allergen_flags.push({slot,fdc_id:record.fdc_id,possible_allergens});
      return {...record,grams,nutrients:nutrients(k=>round(raw[k])),possible_allergens,labels:null,label_status:'disabled'};
    });
    return {slot,foods,totals:sum(rows)};
  });
  const generated_at=Math.floor(Date.now()/1000);
  return {patient_profile:p,bmi:round(p.weight_kg/(p.height_cm/100)**2,2),equation_sex:p.equation_sex,
    activity_factor:factors[p.activity_level],bmr_kcal:round(bmr,2),tdee_kcal:round(bmr*factors[p.activity_level],2),
    daily_totals:sum(daily),meals,allergen_flags,review_required:true,
    review_note:'Check ingredients and cross-contact. Missing flags do not establish safety. Conditions and preferences are recorded only.',
    source,edition,disclaimer,generated_at,expires_at:generated_at+3600};
}

// One deployment-wide random signing secret. D1 never receives plan content or identity.
async function signingKey(env){
  let secret=env.PLAN_SIGNING_KEY;
  if(!secret && env.DB){
    const read=()=>env.DB.prepare('SELECT secret FROM nutrition_signing WHERE id=1').first('secret');
    try {secret=await read()}catch(e){
      if(!String(e.message).includes('no such table'))throw e;
    }
    if(!secret){
      await env.DB.batch([
        env.DB.prepare('CREATE TABLE IF NOT EXISTS nutrition_signing(id INTEGER PRIMARY KEY CHECK(id=1),secret TEXT NOT NULL)'),
        env.DB.prepare('INSERT OR IGNORE INTO nutrition_signing(id,secret) VALUES(1,?)').bind(crypto.randomUUID()+crypto.randomUUID())
      ]);
      secret=await read();
    }
  }
  check(typeof secret==='string'&&secret.length>=32,'Signing unavailable.',503);
  return crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
function signedBytes(user,plan){
  return encoder.encode(JSON.stringify(['healthbrowse-nutrition-v1',user,plan],(_,v)=>
    v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v));
}
export async function localNutrition(env,bearer,pathname,params,body,headers,send){
  const json=(data,status=200)=>Response.json(data,{headers,status});
  try{
    const {url,key}=resolveAuthConfig(env);
    check(url&&key,'Account service unavailable.',503);
    const auth=await send(url+'/auth/v1/user',{headers:{apikey:key,Authorization:bearer},redirect:'manual',signal:AbortSignal.timeout(8000)});
    check(auth.ok,'Could not verify session.',[400,401,403].includes(auth.status)?401:503);
    const user=(await auth.json()).id;
    check(typeof user==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(user),'Invalid session.',401);
    if(pathname.endsWith('/catalog'))return json(names);
    if(pathname.endsWith('/search'))await loadDatabase();
    if(pathname.endsWith('/search'))return json({foods:search(params.get('query')),edition});
    let input;
    try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body))}catch{return json({detail:'Invalid JSON.'},400)}
    if(pathname.endsWith('/generate')){
      await loadDatabase();
      const plan=calculate(input);
      const mac=await crypto.subtle.sign('HMAC',await signingKey(env),signedBytes(user,plan));
      const signature=Array.from(new Uint8Array(mac),b=>b.toString(16).padStart(2,'0')).join('');
      return json({plan,signature});
    }
    shape(input,['plan','signature']);
    const {plan,signature}=input;
    check(typeof signature==='string'&&/^[a-f0-9]{64}$/.test(signature)&&plan);
    const bytes=Uint8Array.from(signature.match(/../g),s=>parseInt(s,16));
    check(await crypto.subtle.verify('HMAC',await signingKey(env),bytes,signedBytes(user,plan)),'Plan verification failed.',403);
    check(plan.expires_at>Date.now()/1000,'Generate a new plan.',410);
    return nutritionDocument(plan,params.get('format'),headers);
  }catch(e){
    return e instanceof Problem?json({detail:e.message},e.status):json({detail:'Nutrition request unavailable.'},503);
  }
}
