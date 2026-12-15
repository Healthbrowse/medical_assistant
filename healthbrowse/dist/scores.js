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
