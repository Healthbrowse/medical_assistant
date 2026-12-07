import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate} from 'node:timers/promises';

const source={id:'S1',title:'Breast cancer',url:'https://www.cancer.gov/types/breast'};
const options={mode:'medical',topic:'Breast cancer',query:'What are signs and symptoms of breast cancer?',
  role:'General reader',evidenceGraph:true,articles:[source],
  answer:{supported:true,blocks:[{text:'The cited source describes breast cancer.',references:[source]}]}};
const visual={title:'Breast cancer diagram',src:'/api/browser/public-figure?id=commons-103&asset=1',
  sourceUrl:'https://commons.wikimedia.org/wiki/File:Breast_cancer.svg',alt:'An educational breast diagram.',
  attribution:'Fixture author',license:'CC BY-SA 4.0',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/'};

function fakeDOM(t){
  class Element{
    constructor(tag){this.tagName=tag;this.children=[];this.parentNode=null;this.dataset={};this.attributes={};this.listeners={};this.isConnected=true;}
    append(...children){for(const child of children){child.remove();child.parentNode=this;this.children.push(child);}}
    prepend(...children){for(const child of children)child.remove();for(const child of children)child.parentNode=this;this.children.unshift(...children);}
    replaceChildren(...children){for(const child of [...this.children])child.remove();this.append(...children);}
    remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(child=>child!==this);this.parentNode=null;}
    after(child){const parent=this.parentNode;if(parent){child.remove();child.parentNode=parent;parent.children.splice(parent.children.indexOf(this)+1,0,child);}}
    setAttribute(name,value){this.attributes[name]=value;}
    addEventListener(name,callback){this.listeners[name]=callback;}
    get firstElementChild(){return this.children[0];}
  }
  const previous=globalThis.document;
  globalThis.document={createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag),createTextNode:text=>Object.assign(new Element('#text'),{textContent:text})};
  t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;});
  return tag=>new Element(tag);
}
const all=node=>[node,...node.children.flatMap(all)];
const tagged=(node,tag)=>all(node).filter(item=>item.tagName===tag);

test('a licensed breast-cancer image replaces the cited-text diagram after the independent lookup',async t=>{
  const node=fakeDOM(t),calls=[];let finish;
  t.mock.method(globalThis,'fetch',endpoint=>{calls.push(endpoint);return new Promise(resolve=>{finish=resolve;});});
  const {enrichResult}=await import('../dist/result-enrichment.js?medical-image-success');
  const parent=node('div');
  enrichResult(parent,{...options,visual:{type:'diagram',title:'Breast cancer at a glance'}});
  const slot=parent.children[0];
  assert.equal(slot.dataset.imageState,'loading');
  assert.equal(tagged(slot,'svg').length,1);
  assert.deepEqual(calls,['/api/browser/medical-figure?topic=Breast+cancer']);
  finish(Response.json({visuals:[
    {src:visual.src,sourceUrl:42,title:'Malformed',alt:'Example',attribution:'Fixture'},
    {src:'https://unlicensed.example/photo.jpg',sourceUrl:'https://unlicensed.example/',title:'Unlicensed',alt:'Example',attribution:'Fixture'},
    visual
  ]}));
  await setImmediate();
  assert.equal(slot.dataset.imageState,'available');
  assert.equal(tagged(slot,'svg').length,0,'the source-summary diagram is replaced only after an image is accepted');
  assert.deepEqual(tagged(slot,'img').map(image=>image.src),[visual.src]);
  assert.ok(tagged(slot,'a').some(link=>link.href===visual.sourceUrl));
  assert.ok(tagged(slot,'a').some(link=>link.href===visual.licenseUrl));
});

test('ordinary medical no-match and provider failure stay visible and can be retried',async t=>{
  const node=fakeDOM(t),responses=[Response.json({visual:null,visuals:[]}),new Response(null,{status:502}),Response.json({visual})];
  let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return responses.shift();});
  const {enrichResult}=await import('../dist/result-enrichment.js?medical-image-retry');
  const parent=node('div');enrichResult(parent,options);await setImmediate();
  const slot=parent.children[0],retry=tagged(slot,'button')[0];
  assert.equal(slot.dataset.imageState,'no_match');
  assert.ok(all(slot).some(item=>item.textContent==='Source summary diagram'));
  assert.equal(tagged(slot,'img').length,0);assert.equal(tagged(slot,'svg').length,1);
  assert.equal(retry.hidden,false);
  await retry.onclick();assert.equal(slot.dataset.imageState,'unavailable');assert.equal(retry.hidden,false);
  await retry.onclick();assert.equal(slot.dataset.imageState,'available');assert.equal(retry.hidden,true);
  assert.equal(calls,3,'retry bypasses cached empty and failed responses');
});

test('failed medical image assets preserve attribution, show partial or unavailable, and expose retry',async t=>{
  const node=fakeDOM(t);
  const second={...visual,src:'/api/browser/public-figure?id=commons-104&asset=1',sourceUrl:'https://commons.wikimedia.org/wiki/File:Breast_diagram.svg'};
  t.mock.method(globalThis,'fetch',async()=>Response.json({visuals:[visual,second]}));
  const {enrichResult}=await import('../dist/result-enrichment.js?medical-image-asset-error');
  const parent=node('div');enrichResult(parent,options);await setImmediate();
  const slot=parent.children[0],images=tagged(slot,'img');
  images[0].listeners.error();assert.equal(slot.dataset.imageState,'partial');
  images[1].listeners.error();assert.equal(slot.dataset.imageState,'unavailable');
  assert.ok(images.every(image=>image.hidden));
  assert.equal(tagged(slot,'button')[0].hidden,false);
  assert.ok(tagged(slot,'a').some(link=>link.href===visual.sourceUrl));
  assert.equal(tagged(slot,'svg').length,1);
});

test('aborted or detached medical image views ignore late metadata',async t=>{
  const node=fakeDOM(t);let finish;
  t.mock.method(globalThis,'fetch',()=>new Promise(resolve=>{finish=resolve;}));
  for(const state of ['aborted','detached']){
    const {enrichResult}=await import('../dist/result-enrichment.js?medical-image-'+state);
    const controller=new AbortController(),parent=node('div');
    enrichResult(parent,{...options,signal:controller.signal});
    const slot=parent.children[0];
    if(state==='aborted')controller.abort();else slot.isConnected=false;
    finish(Response.json({visual}));await setImmediate();
    assert.equal(tagged(slot,'img').length,0);
    assert.equal(slot.dataset.imageState,'loading');
  }
});
