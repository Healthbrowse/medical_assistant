// Exact authority + jurisdiction only. Links are for reviewers and carry no applicant data.
export const authorities=[
 ['IN-NMC','National Medical Commission, India','https://www.nmc.org.in/information-desk/indian-medical-register/'],
 ['GB-GMC','General Medical Council, United Kingdom','https://www.gmc-uk.org/registration-and-licensing/the-medical-register'],
 ['US-CA-MBC','Medical Board of California, United States','https://www.mbc.ca.gov/License-Verification/lookup-disclosure.aspx'],
 ['CA-ON-CPSO','College of Physicians and Surgeons of Ontario, Canada','https://register.cpso.on.ca/Advanced-Search01/'],
 ['AU-MBA','Medical Board of Australia, Australia','https://www.ahpra.gov.au/Registration/Registers-of-Practitioners.aspx']
].map(([code,label,url])=>({code,label,url}));
export function authorityFor(value){
 const key=String(value).trim().toLowerCase();
 return authorities.find(a=>a.label.toLowerCase()===key);
}
