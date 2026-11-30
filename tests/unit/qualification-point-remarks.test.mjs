import test from 'node:test';
import assert from 'node:assert/strict';
import * as gas from '../../src/features/qualification/gas-pdf.js';
const ids=['P-1','P-2','P-3'];
test('point remarks remain independent when switching, editing and clearing points',()=>{
 let raw=gas.withPointRemark('',ids,'P-1','Trước bộ lọc');raw=gas.withPointRemark(raw,ids,'P-2','Sau bộ lọc');
 assert.equal(gas.pointRemark(raw,ids,'P-1'),'Trước bộ lọc');assert.equal(gas.pointRemark(raw,ids,'P-2'),'Sau bộ lọc');assert.equal(gas.pointRemark(raw,ids,'P-3'),'');
 raw=gas.withPointRemark(raw,ids,'P-1','Ghi chú đã sửa');assert.equal(gas.pointRemark(raw,ids,'P-2'),'Sau bộ lọc');
 assert.equal(gas.pointRemarksText(raw,ids),'P-1 - Ghi chú đã sửa\nP-2 - Sau bộ lọc');
 raw=gas.withPointRemark(raw,ids,'P-1','  ');assert.equal(gas.pointRemarksText(raw,ids),'P-2 - Sau bộ lọc');
});
test('same remarks on different points are not merged; scope and configuration order are respected',()=>{
 let raw=gas.withPointRemark('',ids,'P-3','Giống nhau');raw=gas.withPointRemark(raw,ids,'P-1','Giống nhau');
 assert.equal(gas.pointRemarksText(raw,ids),'P-1 - Giống nhau\nP-3 - Giống nhau');assert.equal(gas.pointRemarksText(raw,ids,['P-3']),'P-3 - Giống nhau');
 assert.equal(gas.pointRemarksText(raw,ids,[]),'');assert.throws(()=>gas.withPointRemark(raw,ids,'OUTSIDE','x'));
});
test('multiline comments preserve embedded point-like text and legacy general remarks are not assigned to a point',()=>{
 const legacy='Nhận xét chung cũ';let raw=gas.withPointRemark(legacy,ids,'P-1','Dòng một\nP-2 - đây vẫn là nội dung của P-1\nDòng ba');
 assert.equal(gas.pointRemark(raw,ids,'P-1'),'Dòng một\nP-2 - đây vẫn là nội dung của P-1\nDòng ba');assert.equal(gas.pointRemark(raw,ids,'P-2'),'');
 assert.equal(gas.generalRemark(raw,ids),legacy);assert.equal(gas.pointRemark(legacy,ids,'P-1'),'');assert.equal(gas.pointRemarksText(legacy,ids),legacy);
 assert.ok(gas.pointRemarksText(raw,ids).includes('Nhận xét chung: '+legacy));
});
test('a single nonblank point has its identifier, blanks have no placeholder',()=>{
 assert.equal(gas.pointRemarksText('P-2 - ghi chú\nP-3 -  ',ids),'P-2 - ghi chú');assert.equal(gas.pointRemarksText('',ids),'');
});
