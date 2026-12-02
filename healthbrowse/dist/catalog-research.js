async function request(kind,topic,signal){
 const response=await fetch('/api/research/'+kind+'?'+new URLSearchParams({topic}),{signal,credentials:'same-origin'});
 if(!response.ok)throw Error('Research source unavailable.');
 return response.json();
}
export const searchEvidence=(topic,signal)=>request('evidence',topic,signal);
export const findFigures=(topic,signal)=>request('figures',topic,signal);
