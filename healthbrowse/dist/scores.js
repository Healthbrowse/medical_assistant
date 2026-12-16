// Original component point values only. Do not infer missing measurements.
const binary=(label,weight=1)=>[label,[0,weight]];
export const scores={
 'Wells (PE)':['https://www.nice.org.uk/guidance/ng158/chapter/recommendations',[
  binary('Clinical signs of DVT',3),binary('PE more likely than alternative',3),binary('Pulse >100/min',1.5),
  binary('Immobilised >3 days or surgery in previous 4 weeks',1.5),binary('Prior DVT or PE',1.5),binary('Haemoptysis'),binary('Malignancy per criteria')]],
 HEART:['https://pmc.ncbi.nlm.nih.gov/articles/PMC6005932/',['History','ECG','Age','Risk factors','Troponin'].map(k=>[k,[0,1,2]])],
 'CURB-65':['https://www.nice.org.uk/guidance/ng250/chapter/recommendations',['Confusion per criteria','Urea >7 mmol/L','Respirations ≥30/min','SBP <90 or DBP ≤60 mmHg','Age ≥65 years'].map(k=>binary(k))],
 'SOFA (original)':['https://www.merckmanuals.com/professional/multimedia/table/sequential-organ-failure-assessment-sofa-score',['Respiratory','Platelets','Liver','Cardiovascular','GCS','Renal'].map(k=>[k,[0,1,2,3,4]])]
};
export function total(name,values){
 const fields=scores[name]?.[1];
 if(!fields||fields.length!==values.length||fields.some(([,allowed],i)=>!allowed.some(v=>String(v)===values[i])))return null;
 return values.reduce((sum,v)=>sum+Number(v),0);
}

// Interpret only complete, validated component selections. Thresholds follow
// the reference linked alongside each calculator above.
export function explainScore(name,values){
 const n=total(name,values);
 if(n===null)return null;
 const contributors=scores[name][1].flatMap(([label],i)=>Number(values[i])?[label+' (+'+values[i]+')']:[]);
 let meaning;
 switch(name){
  case 'CURB-65': {
   const band=n<=1?'low (0–1)':n===2?'intermediate (2)':'high (3–5)';
   meaning='For adults assessed in hospital with community-acquired pneumonia, this score falls in the '+band+' risk group for death within 30 days. Interpret it alongside clinical findings.';
   break;
  }
  case 'HEART': {
   const band=n<=3?'low (0–3)':n<=6?'moderate (4–6)':'high (7–10)';
   meaning='For adults with chest pain being evaluated for suspected acute coronary syndrome, this score indicates '+band+' risk of a major cardiac event within six weeks. The score alone cannot rule out a heart attack.';
   break;
  }
  case 'Wells (PE)':
   meaning=n<=4?'Pulmonary embolism is classified as unlikely (4 points or fewer) on the two-level Wells scale. This result alone cannot rule out a clot in the lungs.':'Pulmonary embolism is classified as likely (over 4 points) on the two-level Wells scale. Further assessment is needed to confirm a clot in the lungs.';
   break;
  case 'SOFA (original)':
   meaning='This score sums dysfunction across six organ systems (0–4 points each). Higher totals reflect more dysfunction. Compare with baseline and review each component. A single total cannot diagnose sepsis.';
   break;
  default:return null;
 }
 return {points:n,meaning,contributors};
}
