import test from 'node:test';
import assert from 'node:assert/strict';
import * as remarks from '../../src/features/qualification/pdf-remarks.js';
import {pointRemarksText} from '../../src/features/qualification/point-remarks.js';
const font={widthOfTextAtSize:(text,size)=>Array.from(text).length*size*.5};
test('annex wraps long URLs and combining-character tokens without dropping characters',()=>{
 for(const word of ['https://example.test/'+('abc123'.repeat(100)),('a\u0301'.repeat(300))]){
  const lines=remarks.wrapRemarkText(word,font,13,200);assert.ok(lines.length>1);assert.equal(lines.join(''),word);assert.ok(lines.every(line=>font.widthOfTextAtSize(line,13)<=200));
 }
});
test('long scoped remarks append complete annex pages and preserve original pages and input',()=>{
 const ids=Array.from({length:40},(_,i)=>'P'+String(i+1).padStart(2,'0'));
 const raw=ids.map((id,i)=>id+' - '+(id==='P02'?'':id==='P40'?'OUTSIDE':id==='P01'?'https://example.test/'+('Z'.repeat(250)):`Note${i+1}: `+'all words remain '.repeat(5))).join('\n');
 const items=[{form:'bm01',text:pointRemarksText(raw,ids,ids.slice(0,39))}],before=structuredClone(items),written=[];
 // The private original template/fonts are integration-tested separately. This
 // drawing boundary records actual annex output and forbids painting the base page.
 const original={getSize:()=>({width:595,height:842}),drawText(){throw Error('original page was overwritten');}},pages=[original];
 const pdf={getPages:()=>pages,addPage(){const texts=[];written.push(texts);const page={drawText(text,options){texts.push({text,options});}};pages.push(page);return page;}};
 remarks.appendRemarkPages(pdf,items,font,{id:'report-record',version:7});
 assert.equal(pages[0],original);assert.ok(written.length>1);assert.deepEqual(items,before);
 const content=written.flat().map(x=>x.text).join('\n');for(const id of ids.slice(0,39).filter(x=>x!=='P02'))assert.ok(content.includes(id+' -'),id);
 assert.ok(content.replace(/\s/g,'').includes('https://example.test/'+('Z'.repeat(250))));
 assert.ok(!content.includes('P02 -'));assert.ok(!content.includes('P40 -'));assert.ok(!content.includes('OUTSIDE'));
 for(const page of written){assert.ok(page.some(x=>x.text.includes('report-record')&&x.text.includes('7')));assert.ok(page.some(x=>x.text.startsWith('Phụ lục nhận xét ')));assert.ok(page.every(x=>x.options.y>=25&&x.options.y<=802));}
});
