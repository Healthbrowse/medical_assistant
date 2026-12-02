import {XMLParser} from 'fast-xml-parser';
import {readLimited} from '../server/private-research.mjs';

const base='https://www.ebi.ac.uk/europepmc/webservices/rest/';
const parser=new XMLParser({ignoreAttributes:false,processEntities:false});
function firstFigure(node){
 if(!node||typeof node!=='object')return null;
 for(const [key,value] of Object.entries(node)){
  if(key==='fig'){
   for(const fig of [].concat(value))if(/^[\w.-]{1,100}$/.test(fig?.['@_id'])&&fig.graphic&&['number','string'].includes(typeof fig.label))return fig;
  }else{const fig=firstFigure(value);if(fig)return fig}
 }
 return null;
}
export async function catalogFigures(topic){
 const signal=AbortSignal.timeout(12000);
 const search=await fetch(base+'search?'+new URLSearchParams({query:'TITLE:"'+topic+'" AND OPEN_ACCESS:Y AND SRC:MED',format:'json',pageSize:'5'}),{signal,redirect:'manual'});
 if(!search.ok)throw Error('Search unavailable');
 const rows=(await search.json()).resultList?.result;
 if(!Array.isArray(rows))throw Error('Invalid source response');
 const jobs=rows.filter(r=>/^PMC\d+$/.test(r.pmcid)&&!/(retract|withdraw|correction|erratum)/i.test(r.title)).slice(0,3).map(async r=>{
  const response=await fetch(base+r.pmcid+'/fullTextXML',{signal,redirect:'manual'});if(!response.ok)throw Error('Article unavailable');
  const xml=new TextDecoder().decode(await readLimited(response.body,4*1024*1024));
  const fig=firstFigure(parser.parse(xml));if(!fig)return null;
  return {title:String(fig.label)+' · '+r.title,publisher:'PubMed Central',kind:'Published figure',url:'https://pmc.ncbi.nlm.nih.gov/articles/'+r.pmcid+'/figure/'+fig['@_id']+'/',detail:'Open the original figure and caption.'};
 });
 const pages=await Promise.allSettled(jobs);
 if(pages.length&&pages.every(p=>p.status==='rejected'))throw Error('Figure sources unavailable');
 return pages.flatMap(p=>p.status==='fulfilled'&&p.value?[p.value]:[]);
}
