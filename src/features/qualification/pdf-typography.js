import {PDFArray,PDFName,decodePDFRawStream,rgb} from 'pdf-lib';

// Only filled text loses bold; static template titles and italic style are retained.
const regularFonts={timesBold:'times',arialBold:'arial',timesBoldItalic:'timesItalic',arialBoldItalic:'arialItalic'};
export const normalPrintFont=key=>regularFonts[key]||key;

// Exact original BM01 source and decoded-stream hashes. Ranges select only text
// in the four size/unit subheaders; borders, limits and measured values are outside.
// Stream: [page, stream index, SHA256, [start,end,cell rect,label][]].
const particleTemplates={"air":{"sha256":"aabcad85136baf56b19c006c718fd4ed26a9b120b7d4930de897b40241dcbbc1","streams":[[0,0,"cd8f747de37f7399abe38a7fe0a0c6f2f51a10910edd933eaea5533054077ace",[[38558,39532,[91.900002,444.00684,142.899994,504.306828],"≥ 0,5 µm"],[39533,40614,[143.650009,444.00684,191.64999400000002,502.35553400000003],"≥ 5,0 µm"],[40615,41582,[192.39999,444.00684,246.39999,504.306828],"≥ 0,5 µm"],[41583,42575,[247.14999,444.00684,305.64999,487.406803],"≥ 5,0 µm"]]],[1,0,"33903de58015643f2ff670de597a352e1db5429d979ecec49f6afc7d9d82c865",[[24008,24958,[91.900002,269.45923,142.899994,329.759279],"≥ 0,5 µm"],[24959,26016,[143.650009,269.45923,191.64999400000002,327.808107],"≥ 5,0 µm"],[26017,26960,[192.39999,269.45923,246.39999,329.759279],"≥ 0,5 µm"],[26961,27929,[247.14999,269.45923,305.64999,312.859376],"≥ 5,0 µm"]]],[2,0,"cde67ce750ffc3f70308e2bb12c95830ee2f512aef5f5b84b36528cd42de4f83",[[24008,24956,[91.900002,269.45923,142.899994,329.759279],"≥ 0,5 µm"],[24957,26012,[143.650009,269.45923,191.64999400000002,327.808107],"≥ 5,0 µm"],[26013,26954,[192.39999,269.45923,246.39999,329.759279],"≥ 0,5 µm"],[26955,27922,[247.14999,269.45923,305.64999,312.859376],"≥ 5,0 µm"]]],[3,0,"d8b562d3ded44504fcc469b97da53d2043bcced36f11b777de8319a4fc1cf937",[[24008,24958,[91.900002,269.45923,142.899994,329.759279],"≥ 0,5 µm"],[24959,26016,[143.650009,269.45923,191.64999400000002,327.808107],"≥ 5,0 µm"],[26017,26960,[192.39999,269.45923,246.39999,329.759279],"≥ 0,5 µm"],[26961,27929,[247.14999,269.45923,305.64999,312.859376],"≥ 5,0 µm"]]],[4,0,"8d4871dd315caabb7a56836a2949b9fff067b4de9a4667944749dd667b4c322e",[[23172,24122,[91.900002,269.45898,142.899994,329.759029],"≥ 0,5 µm"],[24123,25180,[143.650009,269.45898,191.64999400000002,327.807857],"≥ 5,0 µm"],[25181,26124,[192.39999,269.45898,246.39999,329.759029],"≥ 0,5 µm"],[26125,27093,[247.14999,269.45898,305.64999,312.859126],"≥ 5,0 µm"]]]]},"nitrogen":{"sha256":"d9bbde9c16047dd9ad57e784e8e5bb2aa8d3d04b1299f70c578ebe69265520f5","streams":[[0,0,"849d6c3b0a1739aea04a986bd2a94ca6a6423bec72759897933966646985b936",[[38982,39956,[80.650002,429.05811,133.899994,489.358098],"≥ 0,5 µm"],[39957,40982,[134.650009,429.05811,191.64999400000002,472.458073],"≥ 5,0 µm"],[40983,41950,[192.39999,429.05811,246.39999,489.358098],"≥ 0,5 µm"],[41951,42943,[247.14999,429.05811,305.64999,472.458073],"≥ 5,0 µm"]]],[1,0,"46ee08606b77a2908dd32e5bef15b2c47483296d21da37d4055344faa303b3df",[[23893,24840,[80.650002,254.5105,133.899994,314.81054900000004],"≥ 0,5 µm"],[24841,25840,[134.650009,254.5105,191.64999400000002,297.910646],"≥ 5,0 µm"],[25841,26781,[192.39999,254.5105,246.39999,314.81054900000004],"≥ 0,5 µm"],[26782,27748,[247.14999,254.5105,305.64999,297.910646],"≥ 5,0 µm"]]],[2,0,"8c2a9e2338b543f255bf02b8e1c6736c58a3a5a51f273a8d0b452a9561c18f1d",[[23895,24843,[80.650002,254.5105,133.899994,314.81054900000004],"≥ 0,5 µm"],[24844,25843,[134.650009,254.5105,191.64999400000002,297.910646],"≥ 5,0 µm"],[25844,26785,[192.39999,254.5105,246.39999,314.81054900000004],"≥ 0,5 µm"],[26786,27752,[247.14999,254.5105,305.64999,297.910646],"≥ 5,0 µm"]]],[3,0,"68ef7c1fa3d874e1e8e3f5bfb4493da8ce04fa45833781fe9ddb5b5f7f0c24b1",[[21016,21964,[80.650002,254.5105,133.899994,314.81054900000004],"≥ 0,5 µm"],[21965,22964,[134.650009,254.5105,191.64999400000002,297.910646],"≥ 5,0 µm"],[22965,23906,[192.39999,254.5105,246.39999,314.81054900000004],"≥ 0,5 µm"],[23907,24873,[247.14999,254.5105,305.64999,297.910646],"≥ 5,0 µm"]]]]}};

export function stripHeaderText(content,blocks){
  let end=0,out='';
  for(const block of blocks){
    if(!Number.isInteger(block.start)||!Number.isInteger(block.end)||block.start<end||block.end<=block.start||block.end>content.length)throw Error('Invalid particle header range');
    const chunk=content.slice(block.start,block.end),runs=chunk.match(/\bBT\b[\s\S]*?\bET\b/g)||[];
    if(block.textObjects!=null&&runs.length!==block.textObjects)throw Error('Particle header text operations do not match original');
    out+=content.slice(end,block.start)+chunk.replace(/\bBT\b[\s\S]*?\bET\b/g,'');
    end=block.end;
  }
  return out+content.slice(end);
}
async function sha256(bytes){return [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');}
export async function prepareParticleHeaders(pdf,system,form,templateSha){
  const spec=particleTemplates[system];
  if(form!=='bm01'||!spec||spec.sha256!==templateSha)return [];
  const changes=[],cells=[];
  // Validate every source stream before replacing any one of them.
  for(const [pageIndex,streamIndex,expected,entries]of spec.streams){
    const page=pdf.getPages()[pageIndex],contents=page.node.Contents();
    const refs=contents instanceof PDFArray?contents.asArray():[page.node.get(PDFName.of('Contents'))];
    const bytes=decodePDFRawStream(pdf.context.lookup(refs[streamIndex])).decode();
    if(await sha256(bytes)!==expected)throw Error('Particle header source stream does not match original template');
    const blocks=entries.map(([start,end,rect,label])=>({start,end,rect,label,textObjects:label.includes('0,5')?7:8}));
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    changes.push({page,refs,streamIndex,bytes:new TextEncoder().encode(stripHeaderText(text,blocks))});
    // Original clip heights follow fragmented text; all four physical cells share one row.
    const top=Math.min(...blocks.map(b=>b.rect[1])),bottom=Math.max(...blocks.map(b=>b.rect[3]));
    cells.push(...blocks.map(({rect,label})=>({page:pageIndex,rect:[rect[0],top,rect[2],bottom],label})));
  }
  for(const {page,refs,streamIndex,bytes}of changes){
    refs[streamIndex]=pdf.context.register(pdf.context.flateStream(bytes));
    page.node.set(PDFName.of('Contents'),pdf.context.obj(refs));
  }
  return cells;
}
export function drawParticleHeaders(pdf,cells,font){
  const size=11,lineHeight=13;
  for(const {page,rect,label}of cells){
    const lines=[label,'/m³'],width=rect[2]-rect[0],height=rect[3]-rect[1];
    if(lines.some(text=>font.widthOfTextAtSize(text,size)>width-4))throw Error('Particle header label exceeds original cell');
    const firstBaseline=rect[1]+(height-2*lineHeight)/2+size;
    lines.forEach((text,index)=>pdf.getPages()[page].drawText(text,{font,size,x:rect[0]+(width-font.widthOfTextAtSize(text,size))/2,y:pdf.getPages()[page].getHeight()-firstBaseline-index*lineHeight,color:rgb(0,0,0)}));
  }
}
