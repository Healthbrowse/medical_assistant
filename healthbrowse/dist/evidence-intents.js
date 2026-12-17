// A condition (the retrieval subject) and the requested type of guidance
// are separate. Keep these labels server-side; they are not diagnoses.
export function evidenceIntents(question=''){
 const value=String(question).normalize('NFKC').toLowerCase();
 const intents=[];
 if(/\b(treat(?:ment|ments|ed|ing)?|therap(?:y|ies)|medication|medications|medicines?|scabicides?|remedies|manage(?:ment)?)\b/.test(value))intents.push('treatment');
 if(/\b(diets?|dietary|nutrition(?:al)?|foods?|fruits?|vegetables?|eat(?:ing)?|meals?|vegetarian|vegan|protein|vitamins?|minerals?|supplements?|carbohydrates?|calories|dairy|hydration)\b/.test(value))intents.push('nutrition');
 if(/\b(wellness|wellbeing|well-being|healthy living|healthy lifestyle|general health|fitness|exercise|sleep|stress|self-care)\b/.test(value))intents.push('wellness');
 if(/\b(prevent(?:ion|ing)?|avoid|spread|household|reinfest|risk|contact)\b/.test(value))intents.push('prevention');
 if(/\b(symptoms?|itch(?:ing)?|rashes?|burrows?|signs?)\b/.test(value))intents.push('symptoms');
 return intents;
}
