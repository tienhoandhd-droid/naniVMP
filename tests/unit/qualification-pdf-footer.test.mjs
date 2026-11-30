import test from 'node:test';
import assert from 'node:assert/strict';
import * as gas from '../../src/features/qualification/gas-pdf.js';
const layout={air:'17dc9145cd5925de16d9b793b9fe9f469befd2d34975bd850dd5bf0f81aa9f2f',nitrogen:'1eab96cc78745c9a9be02f59bb8763315f8e20568d75a552b5ed99e7a27eb42e'};
const hashes={air01:'aabcad85136baf56b19c006c718fd4ed26a9b120b7d4930de897b40241dcbbc1',air02:'d76022ebc235d1b905f62d2e30b4bb892abfea814655b3b390e1de9c09ec6275',n205:'95773bcd4acc40e40f8c14a0d8aa6d360995e2abdb7976430f12b28440410c99'};
const text=(type,key,rect,form='bm01')=>({kind:'text',source:{type,key,...(type==='summary'?{form}:{})},rect,fontKey:'times',size:13,align:'left',valign:'middle',padding:2,lineSpacing:100});
const pages=(n,writes)=>Array.from({length:n},(_,i)=>({writes:i===n-1?writes:[]}));
// Expected positions were measured independently from the original PDF text baselines.
test('summary counts align to the Vietnamese dotted lines rather than the English labels',()=>{
 const input=pages(6,[text('summary','pass',[245,447,545,472])]);const before=structuredClone(input);
 const out=gas.gasPrintPages('air','bm01',input,hashes.air01,layout.air);
 assert.equal(out[5].writes[0].baseline,443.9253);assert.equal(out[5].writes[0].rect[0],204.338);assert.equal(out[5].writes[0].padding,0);
 assert.deepEqual(input,before);assert.deepEqual(out[5].writes[0].source,input[5].writes[0].source);
});
test('air BM02 reviewer and Remarks move to their original page4, not the final conclusion page5',()=>{
 const remarks={...text('meta','remarks_bm02',[30,205,560,280]),valign:'top',padding:4};
 const out=gas.gasPrintPages('air','bm02',pages(5,[text('meta','reviewed_by_bm02',[85,302,285,345]),remarks]),hashes.air02,layout.air);
 assert.equal(out[4].writes.length,0);assert.equal(out[3].writes.length,2);
 const reviewer=out[3].writes.find(x=>x.source.key==='reviewed_by_bm02'),note=out[3].writes.find(x=>x.source.key==='remarks_bm02');
 assert.equal(reviewer.baseline,588.6533);assert.equal(reviewer.rect[0],33.4);
 assert.deepEqual(note.rect,[30,435.763,560,525.7115]);
});
test('nitrogen BM05 fail count uses its distinct line and stays after the printed colon',()=>{
 const out=gas.gasPrintPages('nitrogen','bm05',pages(4,[text('summary','fail',[245,493,545,518],'bm05')]),hashes.n205,layout.nitrogen);
 const op=out[3].writes[0];assert.equal(op.baseline,497.9553);assert.ok(op.rect[0]>80.684&&op.rect[0]<85);
});
test('unknown source assets and already positioned fields keep their existing geometry',()=>{
 const known=pages(6,[text('summary','pass',[245,447,545,472])]);
 for(const [sha,lsha]of [['unknown',layout.air],[hashes.air01,'unknown']])assert.deepEqual(gas.gasPrintPages('air','bm01',known,sha,lsha),known);
 const explicit=pages(6,[{...text('summary','pass',[245,447,545,472]),baseline:443}]);
 assert.deepEqual(gas.gasPrintPages('air','bm01',explicit,hashes.air01,layout.air),explicit);
 const different=pages(6,[text('summary','pass',[10,20,30,40])]);assert.deepEqual(gas.gasPrintPages('air','bm01',different,hashes.air01,layout.air),different);
});
test('failed point codes use both original dotted lines without dropping codes',()=>{
 const out=gas.gasPrintPages('air','bm01',pages(6,[text('summary','failed_codes',[65,548,545,573])]),hashes.air01,layout.air);
 const op=out[5].writes[0];assert.deepEqual(op.lineBaselines,[563.5151,593.4126]);assert.equal(op.rect[3],596.4126);
});

test('nitrogen BM01 retains both finite source baselines for wrapped failed codes',()=>{
 const out=gas.gasPrintPages('nitrogen','bm01',pages(5,[text('summary','failed_codes',[65,548,545,573],'bm01')]),'d9bbde9c16047dd9ad57e784e8e5bb2aa8d3d04b1299f70c578ebe69265520f5',layout.nitrogen);
 const op=out[4].writes[0];assert.deepEqual(op.lineBaselines,[375.7881,390.7368]);assert.ok(op.rect.every(Number.isFinite));
});

test('nitrogen BM02 retains both finite source baselines for wrapped failed codes',()=>{
 const out=gas.gasPrintPages('nitrogen','bm02',pages(5,[text('summary','failed_codes',[65,548,545,573],'bm02')]),'c015ec1860652486aaac2662d85d099e244d9517fd3baee3dcc4362ae42f026c',layout.nitrogen);
 const op=out[4].writes[0];assert.deepEqual(op.lineBaselines,[375.7881,405.6855]);assert.ok(op.rect.every(Number.isFinite));
});
