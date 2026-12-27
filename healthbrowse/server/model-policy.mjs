// Operator policy only: a disabled checkpoint is not a provider health result.
// Match exact requested IDs; unrelated names, aliases and empty entries are inert.
function listed(setting,model){
 return typeof setting==='string'&&typeof model==='string'&&!!model&&
  setting.split(',').some(entry=>entry.trim()===model);
}

// Global exclusions always win. Text exclusions apply to every caller except
// the explicitly scoped synthetic image endpoint.
export function isModelDisabled(env,model,scope='text'){
 return listed(env.MODEL_DISABLED_MODELS,model)||
  (scope!=='synthetic-scan'&&listed(env.MODEL_DISABLED_TEXT_MODELS,model));
}
