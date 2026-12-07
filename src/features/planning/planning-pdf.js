import {PDFDocument,rgb} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
const W=841.89,H=595.28,M=28,LINE=12,SIZE=8.2;
const weights=[150,78,75,75,66,52,90,64,80,65,82];
const navy=rgb(.09,.22,.30),teal=rgb(.08,.42,.39),gray=rgb(.38,.45,.49),white=rgb(1,1,1);
/** Unicode PDF with bounded cells; every line continues onto subsequent pages. */
export async function renderPlanningPdf(report,fontBytes){
 const widths=weights.slice(0,report.headers.length).map(n=>n*(W-2*M)/weights.slice(0,report.headers.length).reduce((a,b)=>a+b,0));
 const pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);
 const font=await pdf.embedFont(fontBytes,{subset:true});
 const supported=new Set(font.getCharacterSet());
 const clean=value=>Array.from(String(value).normalize('NFC').replace(/\r/g,'').replace(/\t/g,'  ')).map(c=>c==='\n'||supported.has(c.codePointAt(0))?c:'?').join('');
 function wrap(value,width,size=SIZE){
  return clean(value).split('\n').flatMap(paragraph=>{
   const lines=[];let line='';
   for(const word of paragraph.split(/(\s+)/)){
    if(font.widthOfTextAtSize(line+word,size)<=width){line+=word;continue;}
    if(line.trim()){lines.push(line.trimEnd());line='';}
    for(const char of word.trimStart()){
     if(font.widthOfTextAtSize(line+char,size)>width&&line){lines.push(line);line='';}
     line+=char;
    }
   }
   return [...lines,line.trimEnd()];
  });
 }
 let page,y;const layout=[];
 const text=(value,x,baseline,size=SIZE,color=navy)=>page.drawText(clean(value),{x,y:baseline,font,size,color});
 function newPage(section){
  page=pdf.addPage([W,H]);page.drawRectangle({x:0,y:H-52,width:W,height:52,color:navy});
  text('VMP · KẾ HOẠCH TUẦN',M,H-29,16,white);
  text(section.title+' · '+section.period,M,H-76,12);y=H-94;
 }
 function paragraph(value,section,size=9){
  for(const line of wrap(value,W-2*M,size)){
   if(y<54)newPage(section);
   text(line,M,y,size,gray);y-=size+5;
  }y-=6;
 }
 function tableHeader(section){
  if(y<85)newPage(section);
  const labels=report.headers.map((label,i)=>wrap(label,widths[i]-12,8));
  const h=Math.max(36,14+11*Math.max(...labels.map(lines=>lines.length)));
  if(y-h<54)newPage(section);
  page.drawRectangle({x:M,y:y-h,width:W-2*M,height:h,color:teal});let x=M;
  labels.forEach((lines,i)=>{lines.forEach((line,j)=>text(line,x+6,y-13-j*11,8,white));x+=widths[i];});y-=h;
 }
 for(const section of report.sections){
  newPage(section);
  paragraph('Xuất lúc '+report.generatedAt+' (UTC+7) · Thứ Bảy gửi trước: '+report.sendDate,section);
  paragraph('Bộ lọc: '+report.filters,section);
  const s=report.stats;
  paragraph(`Tuần chọn: ${s.current} việc · Tuần trước: ${s.achieved}/${s.previous} đã đạt · ${s.unfinished} chưa đạt · ${s.unscheduled} chưa bố trí tuần này`,section);
  paragraph(report.note,section,8);
  tableHeader(section);
  if(!section.rows.length){paragraph('Không có công việc theo bộ lọc.',section);continue;}
  for(const [index,item] of section.rows.entries()){
   const cells=item.cells.map((value,i)=>wrap(value,widths[i]-12)),count=Math.max(...cells.map(c=>c.length));let start=0;
   while(start<count){
    if(y<68){newPage(section);tableHeader(section);}
    const capacity=Math.max(1,Math.floor((y-42-14)/LINE)),take=Math.min(count-start,capacity),height=take*LINE+14;
    page.drawRectangle({x:M,y:y-height,width:W-2*M,height,color:item.attention?rgb(1,.945,.84):index%2?rgb(.94,.965,.97):white});let x=M;
    cells.forEach((lines,i)=>{
     layout.push({x,y:y-height,width:widths[i],height});
     lines.slice(start,start+take).forEach((line,j)=>text(line,x+6,y-15-j*LINE));
     x+=widths[i];
    });
    page.drawLine({start:{x:M,y:y-height},end:{x:W-M,y:y-height},thickness:.4,color:rgb(.81,.87,.89)});
    y-=height;start+=take;
    if(start<count){newPage(section);tableHeader(section);}
   }
  }
 }
 const pages=pdf.getPages();pages.forEach((p,i)=>{page=p;text('VMP · CPC1 Hà Nội',M,17,8,gray);const footer=`Trang ${i+1} / ${pages.length}`;text(footer,W-M-font.widthOfTextAtSize(footer,8),17,8,gray);});
 pdf.setTitle('Kế hoạch tuần · '+report.period);pdf.setAuthor('VMP · CPC1 Hà Nội');
 return {bytes:await pdf.save(),pages:pages.length,layout};
}
