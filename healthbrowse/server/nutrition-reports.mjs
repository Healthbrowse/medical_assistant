// Worker-compatible in-memory writers. Both formats share the same report rows.
import {strToU8,zipSync} from 'fflate';

const title='Personalized Nutrition & Diet Plan';
const number=x=>x==null?'N/A':x>0&&x<0.01?'<0.01':String(Number(x.toFixed(2)));
const xml=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const iso=ms=>new Date(ms).toISOString().slice(0,10);
function layout(plan){
  const p=plan.patient_profile,rows=[];
  function row(values,widths,style='plain'){rows.push({values:values.map(String),widths,style})}
  const line=(s,style)=>row([s],[100],style);
  line('HEALTHBROWSE AI    /    NUTRITION                                  '+iso(plan.generated_at*1000)+' UTC','bar');
  line(title,'title');
  const pair=(a,b,c,d)=>row([a,b,c,d],[19,31,24,26]);
  pair('Patient',p.name,'Age / BMI',p.age+' years / '+plan.bmi);
  pair('Activity',p.activity_level,'BMR estimate',plan.bmr_kcal+' kcal');
  pair('Preference',p.dietary_preference,'Daily calorie target',plan.tdee_kcal+' kcal');
  pair('Conditions',p.medical_conditions.join(', ')||'None listed','Allergies',p.allergies.join(', ')||'None listed');
  line('Target is estimated maintenance (Mifflin-St Jeor). Listed portions may be incomplete. N/A means missing data.');
  line(plan.review_note,'warning');
  for(const m of plan.meals)for(const f of m.foods)if(f.possible_allergens.length)
    line(m.slot+' / '+f.name+' - possible match for '+f.possible_allergens.join(', '),'warning');
  line('Daily nutrients from listed portions','bar');
  const items=Object.entries(plan.daily_totals).map(([key,value])=>{
    const name=key.replace(/_([^_]+)$/,' ($1)').replaceAll('_',' ');
    return [name[0].toUpperCase()+name.slice(1),number(value)];
  });
  for(let i=0;i<items.length;i+=2)row([...items[i],...items[i+1]],[33,17,33,17]);
  line('Meal schedule','bar');
  const widths=[32,7,9,9,9,8,8,9,9];
  row(['Meal / food','g','kcal','Pro g','Carb g','Fat g','Fiber g','Na mg','K mg'],widths,'head');
  for(const m of plan.meals)for(const f of m.foods){
    row([m.slot+' / '+f.name,number(f.grams),...['calories_kcal','protein_g','carbs_g','fat_g','fiber_g','sodium_mg','potassium_mg'].map(k=>number(f.nutrients[k]))],widths);
  }
  return {rows,footer:[plan.source+' / '+plan.edition,plan.disclaimer]};
}

function docx({rows,footer}){
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const types='application/vnd.openxmlformats-officedocument.wordprocessingml.';
  const files={};
  const put=(path,data)=>{files[path]=strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+data)};
  function paragraph(value,size,color,bold=false){
    return '<w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr>'+
      (bold?'<w:b/>':'')+'<w:color w:val="'+color+'"/><w:sz w:val="'+size+'"/></w:rPr><w:t xml:space="preserve">'+xml(value)+'</w:t></w:r></w:p>';
  }
  const tables=rows.map(({values,widths,style},i)=>{
    const dark=style==='bar'||style==='head',warning=style==='warning';
    const shade=dark?'075D59':warning?'FFF0DF':i%2?'EDF6F5':'F8FAFB';
    const color=dark?'FFFFFF':warning?'81371B':'17354A';
    return '<w:tbl><w:tblPr><w:tblW w:w="10000" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>'+
      widths.map(n=>'<w:gridCol w:w="'+n*100+'"/>').join('')+'</w:tblGrid><w:tr>'+
      values.map((v,j)=>'<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="'+widths[j]*100+'"/><w:shd w:val="clear" w:fill="'+shade+'"/></w:tcPr>'+
        paragraph(v,style==='title'?34:values.length>4?16:18,color,style!=='plain')+'</w:tc>').join('')+'</w:tr></w:tbl>';
  }).join('');
  put('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="'+types+'document.main+xml"/><Override PartName="/word/footer1.xml" ContentType="'+types+'footer+xml"/></Types>');
  function relationship(path,type,target){
    put(path,'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>');
  }
  relationship('_rels/.rels','officeDocument','word/document.xml');
  relationship('word/_rels/document.xml.rels','footer','footer1.xml');
  put('word/footer1.xml','<w:ftr xmlns:w="'+w+'">'+footer.map(s=>paragraph(s,16,'095D59')).join('')+'</w:ftr>');
  put('word/document.xml','<w:document xmlns:w="'+w+'" xmlns:r="'+rel+'"><w:body>'+tables+
    '<w:sectPr><w:footerReference w:type="default" r:id="rId1"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:bottom="1550" w:left="920" w:right="920" w:header="440" w:footer="460" w:gutter="0"/></w:sectPr></w:body></w:document>');
  return zipSync(files);
}

function wrap(value,width){
  const lines=[];
  let rest=value;
  while(rest.length>width){
    let cut=rest.lastIndexOf(' ',width);
    if(cut<1)cut=width;
    lines.push(rest.slice(0,cut));rest=rest.slice(cut).trimStart();
  }
  return [...lines,rest];
}

// Only fixed PDF operators and escaped, single-byte WinAnsi text enter streams.
function pdf({rows,footer}){
  const streams=[],dark='0.03 0.36 0.34',ink='0.08 0.19 0.28';
  let ops='',y=804;
  function draw(s,x,base,size,color,font='F1'){
    const safe=s.replace(/[()\\]/g,c=>'\\'+c).replace(/[\xa0-\xff]/g,c=>'\\'+c.charCodeAt(0).toString(8));
    ops+='BT /'+font+' '+size+' Tf '+color+' rg '+x+' '+base+' Td ('+safe+') Tj ET\n';
  }
  function finish(){
    draw(footer[0],37,63,8,dark,'F2');
    wrap(footer[1],105).forEach((s,i)=>draw(s,37,48-i*11,8,ink));
    draw(String(streams.length+1),547,63,8,dark);
    streams.push(ops);ops='';y=804;
  }
  for(const [index,{values,widths,style}] of rows.entries()){
    const bar=style==='bar'||style==='head',warn=style==='warning',big=style==='title';
    const size=big?18:values.length>4?8:9;
    const cells=values.map((s,i)=>wrap(s,Math.floor((widths[i]*5.2-8)/(size*0.6))));
    const count=Math.max(...cells.map(c=>c.length));
    const step=size+3;
    for(let offset=0;offset<count;){
      if(y<88+step)finish();
      const n=Math.min(count-offset,Math.floor((y-84)/step)),height=n*step+8;
      const bg=bar?dark:warn?'1 .94 .86':index%2?'.92 .96 .96':'.97 .98 .99';
      ops+=bg+' rg 37 '+(y-height)+' 520 '+height+' re f\n';
      let x=41;
      cells.forEach((lines,i)=>{
        lines.slice(offset,offset+n).forEach((s,j)=>draw(s,x.toFixed(1),y-size-4-j*step,size,
          bar?'1 1 1':warn?'.5 .2 .08':ink,big||style==='bar'?'F2':'F1'));
        x+=widths[i]*5.2;
      });
      y-=height+1;offset+=n;
    }
  }
  finish();
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count '+streams.length+' /Kids ['+streams.map((_,i)=>(5+i*2)+' 0 R').join(' ')+'] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  for(const stream of streams){
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+(objects.length+2)+' 0 R >>',
      '<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
  }
  let out='%PDF-1.4\n',xref='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n';
  objects.forEach((obj,i)=>{
    xref+=String(out.length).padStart(10,'0')+' 00000 n \n';
    out+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';
  });
  return strToU8(out+xref+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+out.length+'\n%%EOF\n');
}

export function nutritionDocument(plan,format,headers){
  const data=layout(plan);
  if(format==='pdf' && data.rows.some(r=>r.values.some(v=>/[^\x20-\x7e\xa0-\xff]/.test(v))))
    return Response.json({detail:'Use DOCX to preserve these characters.'},{status:422,headers});
  return new Response(format==='pdf'?pdf(data):docx(data),{headers:{...headers,
    'Content-Type':format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'Content-Disposition':'attachment; filename="nutrition-plan-'+iso(Date.now())+'.'+format+'"'}});
}
