import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import * as pdf from '../../src/features/qualification/pdf.js';

test('entered text uses regular font weight while preserving family and italic style',()=>{
 for(const [input,want]of [['timesBold','times'],['arialBold','arial'],['timesBoldItalic','timesItalic'],['arialBoldItalic','arialItalic'],['times','times'],['timesItalic','timesItalic'],['customFont','customFont']])assert.equal(pdf.normalPrintFont(input),want);
});
test('replacing header text keeps outside text and all clipping/marked-content scaffolding',()=>{
 const prefix='BT outside ET\n',body='q\n90 400 50 60 re\nW* n\nq\nEMC\n/P <</MCID 4>> BDC\nBT /F8 13 Tf <0605> Tj ET\nQ\nq\nBT /F5 8 Tf <0016> Tj ET\nQ\nQ',suffix='\nBT result ET';
 const input=prefix+body+suffix;
 const out=pdf.stripHeaderText(input,[{start:prefix.length,end:prefix.length+body.length}]);
 assert.equal(out,prefix+'q\n90 400 50 60 re\nW* n\nq\nEMC\n/P <</MCID 4>> BDC\n\nQ\nq\n\nQ\nQ'+suffix);
 assert.equal(input,prefix+body+suffix);
});
test('header text replacement rejects invalid or overlapping stream ranges',()=>{
 for(const ranges of [[{start:-1,end:2}],[{start:0,end:20}],[{start:0,end:3},{start:2,end:5}]])assert.throws(()=>pdf.stripHeaderText('123456',ranges),/range/i);
});
test('unrecognized original PDF leaves its streams untouched',async()=>{
 const doc=await PDFDocument.create();doc.addPage();const before=await doc.save();
 assert.deepEqual(await pdf.prepareParticleHeaders(doc,'air','bm01','unknown-source'),[]);
 assert.deepEqual(await doc.save(),before);
});
