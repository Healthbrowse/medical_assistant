import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

test('switch visible answers to Hindi, preserving citations, privacy and original English', async t=>{
 const requests=[];
 const hooks=registerHooks({load(url,context,next){
   if(url.endsWith('/account-client.js'))return {format:'module',shortCircuit:true,
     source:'export const publicConfig={}; export const accountRequest=(...args)=>globalThis.translateMock(...args)'};
   return next(url,context);
 }});
 t.after(()=>{hooks.deregister();delete globalThis.window;delete globalThis.document;delete globalThis.translateMock});
 const spans=[];
 globalThis.window=new EventTarget();
 globalThis.document=Object.assign(new EventTarget(),{documentElement:{lang:'en'},
   createElement:tag=>new Element(tag),querySelectorAll:()=>spans});
 class Element{
   constructor(tag){this.tag=tag;this.dataset={};this.ownerDocument=document;this.childNodes=[];this.isConnected=true}
   set textContent(text){this.childNodes=text?[{textContent:text}]:[]}
   get textContent(){return this.childNodes.map(n=>n.textContent).join('')}
   setAttribute(){}
   removeAttribute(){}
   addEventListener(){}
   append(...nodes){
     for(const node of nodes){
       if(node.parent)node.parent.childNodes=node.parent.childNodes.filter(n=>n!==node);
       node.parent=this;this.childNodes.push(node);
       if(node.className==='hb-answer-copy')spans.push(node);
     }
   }
   replaceChildren(...nodes){this.childNodes=[];this.append(...nodes)}
 }
 globalThis.translateMock=async(path,{body:{texts}})=>{
   requests.push({path,texts});
   return {translations:texts.map(text=>text==='Day 2'?'दिन ३':'हिन्दी उत्तर')};
 };
 const {renderAnswer,renderClinicalSynthesis}=await import('../dist/answer-view.js');
 const root=new Element('main');
 const citation={url:'https://example.org/',title:'Reference',quote:'Original quote',id:'A'};
 renderAnswer(root,{blocks:[{text:'Public answer',references:[citation]}],followUpQuestions:['Follow up?']});
 renderClinicalSynthesis(root,{blocks:[{text:'Clinical example',references:[citation]}]});
 renderAnswer(root,{text:'Private example',localOnly:true});
 renderAnswer(root,{text:'MRN 1234'});
 renderAnswer(root,{text:'Day 2'});
 const initial=root.textContent;
 assert.equal(requests.length,0);
 function change(lang){
   document.documentElement.lang=lang;
   window.dispatchEvent(new Event('healthbrowse-language-change'));
 }
 change('hi');
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(root.textContent,/हिन्दी उत्तर/);
 assert.match(root.textContent,/Original quote/);
 assert.match(root.textContent,/Day 2.*उपलब्ध नहीं/);
 assert.ok(requests.every(r=>r.path==='/api/me/translate'&&r.texts.length<=4));
 const sent=requests.flatMap(r=>r.texts);
 for(const text of ['Clinical example','Public answer','Follow up?'])assert.ok(sent.includes(text));
 for(const text of ['MRN 1234','Original quote','Private example'])assert.ok(!sent.includes(text));
 change('en');
 assert.equal(root.textContent,initial);
 change('hi');change('en');
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(root.textContent,initial);
});
