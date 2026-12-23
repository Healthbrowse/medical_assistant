// Only these fixed aliases can extend the public literature catalog.
const aliases=new Map([
 ['flu',['influenza','flu']],
 ['covid-19',['covid-19','covid 19','covid-19 (coronavirus disease 2019)']],
 ['clostridioides difficile',['clostridioides difficile','clostridium difficile','c. difficile','c. diff','c diff','c. diff infections','clostridium difficile infections']],
 ['babesiosis',['babesiosis','parasites - babesiosis']],
 ['community-acquired pneumonia',['community-acquired pneumonia','community acquired pneumonia']]
]);
export function infectiousTopic(value){
 const name=String(value).trim().toLowerCase();
 for(const [canonical,names] of aliases)if(names.includes(name))return canonical;
 return '';
}
