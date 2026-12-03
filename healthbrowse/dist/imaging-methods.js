// Only these fixed public method questions may leave the private workflow.
export const imagingQuestions=Object.freeze({
 spleen_ct:'How is spleen volume estimated from abdominal CT segmentation, and what limits the interpretation of a research measurement?',
 ct_slice:'Why does estimation of spleen volume on CT require a complete image series?',
 report:'What are the limitations of interpreting medical imaging reports in research?',
 raster:'What are the limitations of using a two-dimensional image for CT volumetry?'
});
export const imagingTopic=kind=>['ct_slice','spleen_ct'].includes(kind)?'Spleen':'Diagnostic Imaging';
