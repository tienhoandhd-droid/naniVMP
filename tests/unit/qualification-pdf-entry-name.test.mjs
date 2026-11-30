import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdf from '../../src/features/qualification/pdf.js';

const name = 'Đàm Nguyễn Khôi Nguyên';
// Catches lost source scoping or changing saved identities instead of formatting the PDF.
test('PDF entry person cells print only the given name for steam, gas and controls', () => {
  for (const source of [
    {type:'row',key:'executor'}, {type:'bm02',key:'executor'},
    {type:'meta',key:'executed_by'}, {type:'row',key:'executed_by'},
    {type:'control',key:'executed_by'},
  ]) assert.equal(pdf.entryPrintText(source,name),'Nguyên',JSON.stringify(source));
});
test('entry names tolerate whitespace, blank and single names', () => {
  const source={type:'row',key:'executor'};
  for(const [input,want] of [[name,'Nguyên'],['  Đàm\tNguyễn  Khôi\u00a0Nguyên  ','Nguyên'],['Nguyên','Nguyên'],['',''],['   ',''],[null,''],[undefined,'']])
    assert.equal(pdf.entryPrintText(source,input),want);
});
test('reviewers, sampling names, report authors and all other PDF text remain complete', () => {
  for(const source of [
    {type:'meta',key:'evaluated_by'}, {type:'meta',key:'reviewed_by_bm01'},
    {type:'meta',key:'concluded_by_bm01'}, {type:'meta',key:'reported_by'},
    {type:'trend',key:'reported_by'}, {type:'row',key:'sampled_by'},
    {type:'meta',key:'remarks'}, {type:'equipment',key:'executor'},
    {type:'computed',key:'result'}, {type:'rowDate',key:'executor'}, undefined,
  ]) assert.equal(pdf.entryPrintText(source,name),name,JSON.stringify(source));
  assert.equal(pdf.entryPrintText({type:'row',key:'p05'},'12,345'),'12,345');
});
