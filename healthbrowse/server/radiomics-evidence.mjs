import {studyIntent} from '../dist/study-intent.js';
// Public source summaries only. Never import study records or fit a patient risk model.
const sources = {
 adcMeaning: [
  'QIBA · Apparent diffusion coefficient on diffusion-weighted MRI',
  'https://pmc.ncbi.nlm.nih.gov/articles/mid/NIHMS2029264/',
  'The apparent diffusion coefficient (ADC) is a measurement from diffusion-weighted MRI that describes how freely water moves within tissue. When comparing scans, measurement variability and the imaging protocol matter. A change in ADC alone does not establish what caused it.'
 ],
 chemoReview: [
  'National Cancer Institute · Chemotherapy and You',
  'https://www.cancer.gov/publications/patient-education/chemotherapy-and-you.pdf',
  'Discuss any change to a chemotherapy schedule with your oncology team before skipping treatment. Your team may recommend adjusting the schedule based on your clinical situation, including side effects.'
 ],
 censoring: [
  'Survival studies · Follow-up and censoring',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC7941573/',
  'Right censoring means that the event has not been observed by the last known follow-up. If follow-up ends before a two-year survival endpoint without a recorded death, the two-year outcome is unknown. That record alone establishes neither death nor survival at two years.'
 ],
 separation: [
  'Medical imaging evaluation · Data leakage',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC10289177/',
  'Multiple images or regions from one patient can be correlated. In medical imaging studies evaluating performance on new patients, keep all views from each patient together when splitting training and test data. Sharing patients across those sets can make performance look better than it is.'
 ],
 refit: [
  'Stability of clinical prediction models',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC10952221/',
  'To assess how sensitive estimated risks are to the development sample, draw bootstrap samples of patients with replacement and repeat the model development process. Compare the predictions from these refitted models for the same person. This measures instability across refits, not the chance that a particular prediction is correct.'
 ],
 scoring: [
  'Developing clinical prediction models · Performance measures',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC11369751/',
  'The Brier score for a binary outcome averages the squared differences between predicted probabilities and observed outcomes coded as zero or one. Lower scores indicate smaller probability errors on the same evaluation sample. The area under the ROC curve (AUC) measures how well a model ranks cases relative to noncases.'
 ],
 diffusion: [
  'Head and neck cancer · Test–retest diffusion MRI',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC12862471/',
  'A head and neck cancer study examined how reproducible apparent diffusion coefficient (ADC) measurements were on repeated diffusion MRI scans using a 1.5 T MR-linac. That experiment concerns MRI measurement repeatability. It does not validate a lung CT survival model.'
 ],
 lungIntroduction: [
  'Radiomics in lung cancer · Clinical applications and limitations',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC13834797/',
  'Lung cancer radiomics uses software to measure features of a lung nodule or tumor on scans such as CT. For example, it can put numbers on the shape of a nodule and how uneven it looks inside (its texture). Researchers are studying whether these measurements can help doctors distinguish benign nodules from cancer or assess how a tumor responds to treatment. Results can vary with scanning methods, and many models still need testing in other hospitals. These measurements alone cannot establish a diagnosis or choose a treatment.'
 ],
 definition: [
  'Radiomics · Image analysis methods and challenges',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC6234198/',
  'Radiomics is the use of software to extract numerical features from medical images. Features can describe the shape of a lesion, the distribution of image intensities and the spatial patterns of those intensities, also called texture.'
 ],
 processing: [
  'CT radiomics variability in small lung nodules',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC6660971/',
  'A lung nodule CT study evaluated how changing voxel geometry and the number of intensity bins affected radiomic feature reproducibility. Comparing features across processing settings tests sensitivity to those settings. It does not measure survival prediction accuracy.'
 ],
 validation: [
  'BMJ · External validation of clinical prediction models',
  'https://www.bmj.com/content/384/bmj-2023-074820',
  'A stable risk estimate can still be inaccurate. External validation tests the model on separate data relevant to the intended population. Calibration compares predicted risks with observed outcomes. Discrimination measures how well the model ranks people by risk. Clinical usefulness requires a separate assessment of the consequences of decisions.'
 ],
 coverage: [
  'Conformal prediction in clinical medical sciences',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC9309105/',
  'With exchangeable calibration and test examples, standard conformal prediction targets coverage across examples. A 90% marginal coverage target does not give a particular patient a 90% probability of a correct prediction. A prediction set can include multiple possible outcomes.'
 ],
 agreement: [
  'Variability and standardization of quantitative imaging',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC7413678/',
  'For paired quantitative imaging measurements, a Bland–Altman analysis examines the differences between measurements. The mean difference describes systematic bias. The 95% limits of agreement describe the expected spread of individual differences. They are distinct from a confidence interval for the average difference.'
 ],
 cohort: [
  'The Cancer Imaging Archive · NSCLC-Radiomics',
  'https://wiki.cancerimagingarchive.net/display/Public/NSCLC-Radiomics',
  'The NSCLC-Radiomics collection, also called Lung1, includes CT images and follow-up data from 422 people with non-small cell lung cancer. Reprocessing the same scans does not create an independent group of patients for external validation.'
 ],
 prognosis: [
  'National Cancer Institute · Understanding cancer prognosis',
  'https://www.cancer.gov/about-cancer/diagnosis-staging/prognosis',
  'Cancer survival statistics describe groups of people. They cannot predict exactly what will happen to one person. Ask your cancer care team how the stage, your general health and your response to treatment affect your outlook.'
 ],
 nsclc: [
  'National Cancer Institute · Non-small cell lung cancer treatment',
  'https://www.cancer.gov/types/lung/patient/non-small-cell-lung-treatment-pdq',
  'For non-small cell lung cancer (NSCLC), prognosis and treatment options depend in part on the stage, including tumor size and whether the cancer has spread. General health also matters when considering treatment.'
 ]
};

export function radiomicsSummaries({question='',topic='',mode,attachments,history}={}) {
 if(attachments?.length)return [];
 const q=String(question).toLowerCase().replace(/[-_]/g,' ');
 const follow=mode==='chat' && /^(?:and |what about |how about |does (?:that|it)|can (?:it|i trust)|why |is (?:that|it)|what does (?:that|it))/.test(q);
 const context=follow && /\b(?:it|that|this|these|those|model|calibration|coverage|survival|prognosis|binning|stability|bootstrap|brier|auc|censoring|leakage)\b/.test(q)?q+' '+String(topic).toLowerCase().replace(/[-_]/g,' '):q;
 const lung=/\b(?:nsclc|non small cell lung cancer|lung cancer|lung ?1)\b/.test(context);
 const named=/\b(?:oncouq|three views[,]? one scan|lung ?1)\b/.test(q);
 const radio=/\bradiomics?\b/.test(context)||named;
 const risk=/\b(?:prognos\w*|surviv\w*|mortality|death|die|life expectancy|how long|outlook|day 730)\b/.test(q);
 const method=/\b(?:accuracy|accurate|stable|stability|consistent|consistency|uncertainty|model\w*|validat\w*|calibrat\w*|discrimination|auc|brier|predict\w*|bootstrap\w*|reliable|reliability)\b/.test(q);
 const keys=new Set();
 // Match complete educational requests only. A personal case or another question
 // following the subject must still go through ordinary evidence selection.
 const plain=q.replace(/[,?.!;:]/g,' ').replace(/\s+/g,' ').trim();
 const intro=plain.match(/^(?:(?:what is|explain|define|describe|how does) )?(?:ct )?(?:lung(?: cancer)?|nsclc|non small cell lung cancer) radiomics(?: work| (?:and )?how (?:does|can) (?:it|this|radiomics) (?:work|help(?: (?:doctors|clinicians|radiologists))?)| (?:and )?(?:its )?(?:uses|clinical applications)| help (?:doctors|clinicians|radiologists))?$/);
 if(intro||/^(?:what is|explain|how (?:does|can)) radiomics (?:in|for) lung cancer(?: (?:and )?how does it help doctors)?$/.test(plain))keys.add('lungIntroduction');
 const study=radio||lung||/\b(?:clinical|medical|oncology|cancer|survival analysis|survival study)\b/.test(context);
 const diffusion=/\b(?:adc|apparent diffusion coefficient)\b/.test(context)&&
  /\b(?:mri|dwi|diffusion|mr linac|head and neck)\b/.test(context);
 if(study&&/\b(?:censor(?:ed|ing)|lost to follow ?up|incomplete follow ?up)\b/.test(q))keys.add('censoring');
 if((radio||lung||/\b(?:imaging|mri|ct scans?)\b/.test(context))&&
    /\b(?:data leakage|patient level split|train(?:ing)? (?:and )?test|split by patient|patient overlap)\b/.test(q))keys.add('separation');
 if(study&&/\b(?:bootstrap\w*|refit\w*|resampl\w*)\b/.test(q))keys.add('refit');
 if(study&&/\b(?:brier|auc|auroc)\b/.test(q))keys.add('scoring');
 if(diffusion&&/\b(?:repeat\w*|reproducib\w*|test retest|variability|scan rescan|agreement|differ\w*)\b/.test(q)&&
    !/\b(?:brain|breast|prostate|liver|stroke)\b/.test(q))keys.add('diffusion');
 if(lung&&risk&&!keys.has('censoring')){
  keys.add('prognosis');
  if(/\b(?:nsclc|non small cell)\b/.test(context))keys.add('nsclc');
 }
 if(/\b(?:mri|adc|ct|imaging|radiomics?)\b/.test(context)&&/\b(?:repeatability|test retest|agreement|bland altman|scan rescan)\b/.test(q))keys.add('agreement');
 if((radio||lung||/\b(?:clinical|medical|oncology|cancer)\b/.test(context))&&/\b(?:conformal|prediction sets?|marginal coverage)\b/.test(q))keys.add('coverage');
 if((named&&!keys.size)||/\b(?:lung ?1|nsclc radiomics dataset)\b/.test(q)||(lung&&/\btcia\b/.test(q)))keys.add('cohort');
 if((named&&keys.has('cohort'))||((radio||lung)&&/\b(?:bins?|binning|bin width\w*|discreti[sz]\w*|voxel\w*|preprocessing|processing|reproducib\w*|same scan|same ct)\b/.test(q)&&!/\b(?:mri|pet|ultrasound)\b/.test(q)&&
   (lung||/\bct\b/.test(q))))keys.add('processing');
 if((named&&keys.has('cohort'))||((radio||lung)&&method))keys.add('validation');
 if(!keys.size&&/\bradiomics\b/.test(q)&&/^(?:(?:what (?:is|are)|explain|define|describe|how does) )?(?:ct |lung |cancer |mri )?radiomics(?: work| features)?[?.! ]*$/.test(q))keys.add('definition');
 const inferred=studyIntent({question,topic,mode,history});
 if(inferred?.label==='decision'&&/\b(?:chemo(?:therapy)?|कीमो)|कीमो/.test(q))keys.add('chemoReview');
 if(inferred?.mri&&/\badc\b|apparent diffusion coefficient/.test(q)&&/\b(?:what is|meaning|stand for|define|explain)\b/.test(q))keys.add('adcMeaning');
 if(inferred&&(!keys.size||question.includes('Clinician clarification / current follow-up:'))){
  const {label,lung}=inferred;
  const educational=lung&&/\bradiomics\b/.test(q)&&!/\b(?:my|patient|therapy|treatment|prognosis|survival|should|dose|bin|width|mri)\b/.test(q)&&/help|use|role|work|explain|what is/.test(q);
  const key=label==='overview'?(educational?'lungIntroduction':'definition'):label==='decision'?'validation':label==='evidence'?'validation':label;
  if(Object.hasOwn(sources,key)&&!(key==='processing'&&!lung&&!/\bct\b/.test(q)))keys.add(key);
 }
 return [...keys].map(key=>{
  const [title,url,text]=sources[key];
  return {title,url,text,heading:title,summary:true,sourceType:'HealthBrowse educational summary of '+title,scopeTerms:[],radiomicsKey:key};
 });
}

export const radiomicsRules=' Distinguish measurement repeatability, model calibration, discrimination and clinical utility when relevant. Never infer an individual diagnosis, survival probability, life expectancy or treatment change from radiomics, a cohort statistic or a prediction set. For personal prognosis, suggest discussing relevant factors with the treating oncology team. Do not attribute unpublished experiment results to public references. Omit unsupported values and cite each supported claim.';
