import {rgb} from 'pdf-lib';


export function wrapRemarkText(text,font,size,width){
  const lines=[],fits=value=>font.widthOfTextAtSize(value,size)<=width;
  const segmenter=globalThis.Intl?.Segmenter?new Intl.Segmenter('vi',{granularity:'grapheme'}):null;
  for(const paragraph of String(text).split('\n')){
    let line='';
    for(const word of paragraph.split(/\s+/).filter(Boolean)){
      const next=line?line+' '+word:word;
      if(fits(next)){line=next;continue;}
      if(line){lines.push(line);line='';}
      if(fits(word)){line=word;continue;}
      const parts=segmenter?Array.from(segmenter.segment(word),part=>part.segment):Array.from(word);
      for(const part of parts){
        if(!fits(part))throw Error('Ký tự nhận xét không vừa trang PDF.');
        if(line&&!fits(line+part)){lines.push(line);line='';}
        line+=part;
      }
    }
    lines.push(line);
  }
  return lines;
}

// Additional remarks pages are part of this generated report, not a replacement
// for any original page. Text is never cut off to fit the template's small box.
export function appendRemarkPages(pdf,items,fallbackFont,report={}){
  for(const {text,form,font=fallbackFont}of items){
    const {width,height}=pdf.getPages()[0].getSize(),size=13,leading=16;
    const lines=wrapRemarkText(text,font,size,width-80);
    const count=Math.floor((height-150)/leading),total=Math.ceil(lines.length/count);
    for(let i=0;i<total;i++){
      const page=pdf.addPage([width,height]),draw=(text,x,y,size)=>page.drawText(text,{x,y,size,font,color:rgb(0,0,0)});
      draw('Nhận xét theo điểm · '+form.toUpperCase(),40,height-40,15);
      if(report.id)draw(`Hồ sơ ${report.id} · phiên bản ${report.version}`,40,height-61,9);
      lines.slice(i*count,(i+1)*count).forEach((line,j)=>{if(line)draw(line,40,height-100-j*leading,size);});
      draw(`Phụ lục nhận xét ${i+1}/${total}`,40,25,10);
    }
  }
}
