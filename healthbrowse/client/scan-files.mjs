import {zipSync,strToU8} from 'fflate';

function word(rows){
 const xml=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const paragraph=(text,heading)=>'<w:p><w:pPr>'+(heading?'<w:keepNext/>':'')+'<w:spacing w:before="'+(heading?180:20)+'" w:after="60"/></w:pPr><w:r><w:rPr>'+
  (heading?'<w:b/><w:color w:val="086F69"/>':'')+'<w:sz w:val="'+(heading?26:22)+'"/></w:rPr><w:t xml:space="preserve">'+xml(text)+'</w:t></w:r></w:p>';
 const body=rows.map(([title,value])=>paragraph(title,true)+value.split('\n').map(line=>paragraph(line,false)).join('')).join('');
 return new Blob([zipSync({
  '[Content_Types].xml':strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  '_rels/.rels':strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
  'word/document.xml':strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'</w:body></w:document>')
 })],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}

// Rasterize text locally so multilingual notes use device fonts. Only the
// report is rendered, never the scan, its metadata or the file name.
function pdf(rows){
 const canvas=document.createElement('canvas');canvas.width=1190;canvas.height=1684;
 const ctx=canvas.getContext('2d'),pages=[];
 let y;
 function start(){
  ctx.fillStyle='white';ctx.fillRect(0,0,1190,1684);
  ctx.fillStyle='#087970';ctx.fillRect(84,66,1022,5);ctx.font='bold 21px sans-serif';
  ctx.fillText('HEALTHBROWSE AI     /     SYNTHETIC FRAME     /     RESEARCH ONLY',84,111);
  ctx.fillText(String(pages.length+1),1050,111);y=146;
 }
 function finish(){
  pages.push(Uint8Array.from(atob(canvas.toDataURL('image/jpeg',.94).split(',')[1]),v=>v.charCodeAt(0)));
 }
 function line(text,heading){
  if(y>(heading?1460:1550)){finish();start()}
  ctx.fillStyle=heading?'#087970':'#172943';ctx.font=heading?'bold 30px sans-serif':'26px sans-serif';
  ctx.fillText(text,84,y+=heading?50:37);
 }
 start();
 const segments=new Intl.Segmenter(undefined,{granularity:'grapheme'});
 for(const [title,value] of rows){
  line(title,true);
  for(const paragraph of value.split('\n')){
   let buffer='';
   for(const word of paragraph.split(/\s+/)){
    if(buffer&&ctx.measureText(buffer+' '+word).width>1010){line(buffer,false);buffer=''}
    if(buffer)buffer+=' ';
    for(const {segment} of segments.segment(word)){
     if(ctx.measureText(buffer+segment).width>1010){line(buffer,false);buffer=''}
     buffer+=segment;
    }
   }
   line(buffer,false);
  }
  y+=10;
 }
 finish();
 const parts=[],offsets=[0];let size=0;
 function add(data){const bytes=typeof data==='string'?strToU8(data):data;parts.push(bytes);size+=bytes.length}
 function obj(id,...chunks){offsets[id]=size;add(id+' 0 obj\n');chunks.forEach(add);add('\nendobj\n')}
 add('%PDF-1.4\n');obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
 obj(2,'<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
 pages.forEach((jpg,i)=>{
  const p=3+i*3,draw='q 595 0 0 842 0 0 cm /Image Do Q\n';
  obj(p,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Image '+(p+1)+' 0 R >> >> /Contents '+(p+2)+' 0 R >>');
  obj(p+1,'<< /Type /XObject /Subtype /Image /Width 1190 /Height 1684 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpg.length+' >>\nstream\n',jpg,'\nendstream');
  obj(p+2,'<< /Length '+draw.length+' >>\nstream\n'+draw+'endstream');
 });
 const startxref=size;
 add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
 offsets.slice(1).forEach(v=>add(String(v).padStart(10,'0')+' 00000 n \n'));
 add('trailer\n<< /Root 1 0 R /Size '+offsets.length+' >>\nstartxref\n'+startxref+'\n%%EOF\n');
 return new Blob(parts,{type:'application/pdf'});
}
export function downloadReport(rows,format){
 const link=document.createElement('a');
 link.href=URL.createObjectURL(format==='Word'?word(rows):pdf(rows));
 link.download='HealthBrowse-Scan-Review.'+(format==='Word'?'docx':'pdf');
 document.body.append(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
