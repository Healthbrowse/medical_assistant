import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate} from 'node:timers/promises';
import {symptomVisualPlan,fetchImageLookup} from '../dist/result-enrichment.js';

const query='Symptoms: itching whole body, rashes, pigmentation on face and neck.';
const planOptions={mode:'medical',query,evidenceGraph:true};

test('symptom images use bounded public concepts independently of answer generation or saving',()=>{
  const plan=symptomVisualPlan({...planOptions,answer:{supported:false,blocks:[]}});
  assert.deepEqual(plan.map(entry=>entry.topic),['Rash','Skin pigmentation','Itching']);
  assert.equal(plan.length,3);
  assert.doesNotMatch(JSON.stringify(plan),/whole body|face|neck|Symptoms:/);
  const personal=symptomVisualPlan({...planOptions,query:'I have itching all over my body and a rash today.'});
  assert.deepEqual(personal.map(entry=>entry.topic),['Rash','Itching']);
  for(const entry of personal) {
    const endpoint='/api/browser/medical-figure?'+new URLSearchParams({topic:entry.topic});
    assert.doesNotMatch(endpoint,/today|body|have/);
  }
});

test('pilot flag, input guards and unknown concepts prevent symptom image retrieval',()=>{
  for(const options of [
    {...planOptions,evidenceGraph:false}, {...planOptions,evidenceGraph:'true'},
    {...planOptions,role:'Clinicians'}, {...planOptions,role:'Medical professional'},
    {...planOptions,mode:'general'}, {...planOptions,answer:{safety:{category:'emergency'}}},
    {...planOptions,answer:{kind:'platform'}},
    {...planOptions,query:'Symptoms: fever and headache.'},
    {...planOptions,query:'I have itching and a rash. My name is Jane Doe.'},
    {...planOptions,query:'I have itching and a rash. jane@example.test'},
    {...planOptions,query:'I have itching and a rash and cannot breathe.'},
    {...planOptions,query:'Symptoms: itching, rashes, swollen lips.'},
    {...planOptions,query:'Symptoms: itching, rashes, trouble breathing.'}
  ]) assert.deepEqual(symptomVisualPlan(options),[],options.query);
  assert.deepEqual(symptomVisualPlan({...planOptions,query:'Symptoms: itching, no rash, pigmentation.'}).map(entry=>entry.id),['pigmentation','itching']);
});

test('image response states distinguish a genuine no-match from outages and invalid payloads',async()=>{
  const endpoint='/api/browser/medical-figure?topic=Rash';
  const get=fetcher=>fetchImageLookup(endpoint,{fetcher});
  assert.deepEqual(await get(async()=>Response.json({visual:null,visuals:[]})),{status:'no_match',visuals:[]});
  for(const fetcher of [
    async()=>new Response(null,{status:502}),
    async()=>{throw new DOMException('deadline','TimeoutError')},
    async()=>Response.json({unexpected:true}),
    async()=>new Response('invalid json')
  ]) assert.deepEqual(await get(fetcher),{status:'unavailable',visuals:[]});
  const visual={title:'Example'};
  assert.deepEqual(await get(async()=>Response.json({visual})),{status:'available',visuals:[visual]});
});

function fakeDOM(t) {
  class Element {
    constructor(tag){this.tagName=tag;this.children=[];this.parentNode=null;this.dataset={};this.attributes={};this.listeners={};this.isConnected=true;}
    append(...children){for(const child of children){child.parentNode=this;this.children.push(child);}}
    replaceChildren(...children){for(const child of this.children)child.parentNode=null;this.children=[];this.append(...children);}
    setAttribute(name,value){this.attributes[name]=value;}
    addEventListener(name,callback){this.listeners[name]=callback;}
    remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(child=>child!==this);this.parentNode=null;}
    after(child){const parent=this.parentNode;if(parent){child.parentNode=parent;parent.children.splice(parent.children.indexOf(this)+1,0,child);}}
    get firstElementChild(){return this.children[0];}
  }
  const previous=globalThis.document;
  globalThis.document={createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag),createTextNode:text=>Object.assign(new Element('#text'),{textContent:text})};
  t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;});
  return tag=>new Element(tag);
}

test('empty text answer still gets loading, failure, retry and no-match image states',async t=>{
  const node=fakeDOM(t),calls=[];
  let retrying=false;
  t.mock.method(globalThis,'fetch',async endpoint=>{
    calls.push(endpoint);
    return !retrying&&endpoint.endsWith('Rash')?new Response(null,{status:502}):Response.json({visuals:[]});
  });
  const {enrichResult}=await import('../dist/result-enrichment.js?image-state-test');
  const parent=node('div');
  enrichResult(parent,{...planOptions,topic:query,answer:{supported:false,blocks:[]},allowLookup:false});
  const slot=parent.children[0];
  assert.equal(slot.dataset.imageState,'loading');
  await setImmediate();
  assert.equal(slot.dataset.imageState,'unavailable');
  assert.equal(calls.length,3);
  assert.deepEqual(calls.map(url=>new URL(url,'https://test.local').searchParams.get('topic')),['Rash','Skin pigmentation','Itching']);
  assert.ok(calls.every(url=>!url.includes('face')&&!url.includes('body')));
  const retry=slot.children.find(child=>child.tagName==='button');
  assert.equal(retry.hidden,false);
  retrying=true;await retry.onclick();
  assert.equal(slot.dataset.imageState,'no_match');
  assert.equal(calls.length,6);
  assert.equal(retry.hidden,true);
  const links=slot.children.find(child=>child.tagName==='ul').children.map(item=>item.children[0].href);
  assert.ok(links.includes('https://medlineplus.gov/skinpigmentationdisorders.html'));
});

test('symptom gallery preserves image rights checks and exposes educational context',async t=>{
  const node=fakeDOM(t);
  const allowed={title:'Rash example',src:'/api/browser/public-figure?id=commons-101&asset=1',
    sourceUrl:'https://commons.wikimedia.org/wiki/File:Rash.png',alt:'Educational rash example',attribution:'Fixture author',
    license:'CC BY 4.0',licenseUrl:'https://creativecommons.org/licenses/by/4.0/'};
  t.mock.method(globalThis,'fetch',async()=>Response.json({visuals:[
    {title:'Unlicensed remote image',src:'https://untrusted.example/rash.jpg'},allowed,
    {title:'Malformed metadata',src:'/api/browser/public-figure?id=commons-102&asset=1',sourceUrl:42,alt:'Example',attribution:'Fixture'}
  ]}));
  const {enrichResult}=await import('../dist/result-enrichment.js?image-rights-test');
  const parent=node('div');enrichResult(parent,{...planOptions,topic:'Rash',answer:{blocks:[]}});
  await setImmediate();
  const slot=parent.children[0];assert.equal(slot.dataset.imageState,'available');
  const gallery=slot.children.find(child=>child.className==='result-images');
  assert.equal(gallery.children.length,1,'duplicate source images are deduplicated across concepts');
  const figure=gallery.children[0],image=figure.children.find(child=>child.tagName==='img');
  assert.equal(image.src,allowed.src);
  const caption=figure.children.find(child=>child.tagName==='figcaption');
  assert.ok(caption.children.some(child=>/does not establish a diagnosis/.test(child.textContent||'')));
  image.listeners.error();
  assert.equal(slot.dataset.imageState,'unavailable');
  assert.equal(image.hidden,true);
});

test('disabled pilot and safety-blocked symptom reports do not start new image requests',async t=>{
  const node=fakeDOM(t);t.mock.method(globalThis,'fetch',()=>assert.fail('unexpected image lookup'));
  const {enrichResult}=await import('../dist/result-enrichment.js?image-disabled-test');
  for(const options of [
    {...planOptions,evidenceGraph:false,allowLookup:false},
    {...planOptions,query:'Symptoms: itching, rash, trouble breathing.',allowLookup:true},
    {...planOptions,query:'I have a rash and itching. My name is Jane Doe.',allowLookup:true},
    {...planOptions,query:'Symptoms: fever and headache.',allowLookup:true},
    {...planOptions,query:'Symptoms: unusual sensation. jane@example.test',allowLookup:true}
  ]) enrichResult(node('div'),{...options,topic:'Rash',answer:{blocks:[]}});
  await setImmediate();
});

test('a false flag or clinician role preserves the legacy single-topic lookup and gallery',async t=>{
  const node=fakeDOM(t),calls=[];
  t.mock.method(globalThis,'fetch',async endpoint=>{calls.push(endpoint);return Response.json({visuals:[]});});
  const {enrichResult}=await import('../dist/result-enrichment.js?image-legacy-test');
  const parent=node('div');
  enrichResult(parent,{...planOptions,evidenceGraph:false,topic:'Rash',allowLookup:true});
  await setImmediate();
  assert.deepEqual(calls,['/api/browser/medical-figure?topic=Rash']);
  assert.equal(parent.children[0].dataset.imageState,undefined);
  const clinicianParent=node('div');
  enrichResult(clinicianParent,{...planOptions,role:'Clinicians',topic:'Itching',allowLookup:true});
  await setImmediate();
  assert.deepEqual(calls,['/api/browser/medical-figure?topic=Rash','/api/browser/medical-figure?topic=Itching']);
  assert.equal(clinicianParent.children[0].dataset.imageState,undefined);
});
