import test from 'node:test';
import assert from 'node:assert/strict';
import { isVmpComplete } from '../../src/lib/vmpDeadlineModel.ts';
import { deriveActivityFields } from '../../src/lib/n8nAdapter.ts';
const row=(id,done=false)=>({id,area:id,line:'',excluded_reason:'',validation_date:done?'2026-12-01':null,report_date:done?'2026-12-02':null,vmp_date:done?'2026-12-03':null});
const scope=(rows)=>({confirmed:true,rows});
test('one completed area cannot finish a two-area VMP, despite legacy done flags/date',()=>{
 const completion_scope=scope([row('A',true),row('B')]);
 assert.equal(isVmpComplete({st:'done',actVmp:'2026-12-03',_raw:{tt_vmp:'completed',vmp_done:true,completion_scope}}),false);
 assert.notEqual(deriveActivityFields({tt_vmp:'completed',ngay_vmp:'2026-12-03',completion_scope}).st,'done');
});
test('all required areas complete permits VMP completion',()=>{
 assert.equal(isVmpComplete({_raw:{completion_scope:scope([row('A',true),row('B',true)])}}),true);
});
test('exclusions need a reason and at least one required area',()=>{
 assert.equal(isVmpComplete({_raw:{completion_scope:scope([{...row('A'),excluded_reason:'Không áp dụng theo QA'}])}}),false);
 assert.equal(isVmpComplete({_raw:{completion_scope:scope([row('A',true),{...row('B'),excluded_reason:'Không áp dụng theo QA'}])}}),true);
});
test('malformed/unconfirmed scopes fail closed even with completed status',()=>{
 for(const completion_scope of [{confirmed:false,rows:[row('A',true)]},{confirmed:true,rows:[]},{confirmed:true,rows:[{...row('A',true),vmp_date:'2026-02-30'}]}])
 assert.equal(isVmpComplete({st:'done',_raw:{completion_scope}}),false);
});

test('strict snapshots reject whitespace exclusions, duplicate places and extra fields', async()=>{
 const {parseCompletionScope}=await import('../../src/features/progress/completionScopeModel.ts');
 for (const invalid of [scope([{...row('A'),excluded_reason:'\t\n'}]),scope([row('A'),{...row('B'),area:' A '}]),scope([{...row('A'),unexpected:true}])])
 assert.equal(parseCompletionScope(invalid),null);
});
