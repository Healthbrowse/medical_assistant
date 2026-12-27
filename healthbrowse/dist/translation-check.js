function numbers(text){
  return (text.replace(/[०-९]/g,d=>String(d.charCodeAt(0)-2406))
    .match(/[<>≤≥±+-]?\s*\d+(?:[.,]\d+)*%?/g)||[]).map(n=>n.replace(/\s/g,'')).join('|');
}

function units(text){
  return (text.match(/(?<![a-zA-Z])(?:mcg|mg|kg|g|mL|ml|dL|dl|L|mmHg|mmol|mol|IU|mEq|µg|μg|cm|mm|bpm)(?![a-zA-Z])/g)||[]).join('|');
}
export function validHindi(source,result){
  return typeof result==='string'&&/[ऄ-ह]/u.test(result)&&numbers(source)===numbers(result)&&units(source)===units(result);
}