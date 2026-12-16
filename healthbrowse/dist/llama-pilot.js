// Both private Ollama hosts serve the same unadapted model tag.
export const llamaPilotModel='llama3.2:3b';
export const llamaPilotLabel='Llama 3.2 3B · staging baseline';
export const llamaProductionLabel='Llama 3.2 3B';
export const llamaPilotTimeoutMs=180000;
export const workersLlamaModel='@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const workersLlamaLabel='Llama 3.3 70B · Cloudflare';

// Clinician chat must fit retrieval, generation and an independent support pass.
export const clinicianLlamaTiming=Object.freeze({request:65000,generation:30000,review:25000,client:75000});
export const clinicianLlamaKey='llama-3.3-70b-clinician';
