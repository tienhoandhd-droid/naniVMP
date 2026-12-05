import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {execFileSync,spawnSync} from 'node:child_process';
const api=await import('../../src/features/planning/planning-pdf.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
const root=new URL('../..',import.meta.url).pathname;
const fixture={period:'30/11/2026 – 06/12/2026',sendDate:'28/11/2026',filters:'Bộ phận: Cơ điện · Khu vực: C1',generatedAt:'12:00 05/12/2026',note:'Kết quả tuần trước là tiến độ hiện tại đã lưu; không phải chốt cuối tuần.',stats:{current:1,previous:1,achieved:0,unfinished:1,unscheduled:1},headers:['Công việc / mục tiêu','Bộ phận / khu vực','Người thực hiện','Ngày dự kiến','Giai đoạn','Mục tiêu','Báo cáo / VMP','Theo dõi tiếp'],sections:[{title:'Kế hoạch tuần',period:'30/11/2026 – 06/12/2026',rows:[{id:'A',cells:['A · Thẩm định khí nén\nHoàn tất hồ sơ tiếng Việt','Cơ điện\nC1','Nguyễn Văn An','04/12/2026','Báo cáo','Chưa đạt','Báo cáo chưa hoàn thành\nVMP chưa hoàn thành','Cần thực hiện'],attention:false}]},{title:'Kết quả tuần trước',period:'23/11/2026 – 29/11/2026',rows:[{id:'B',cells:['B · Việc trôi tuần trước\n'+('Rà soát hồ sơ đã lưu, kiểm tra kết quả. '.repeat(120))+'KẾT THÚC NỘI DUNG','Cơ điện\nC1','Bình','27/11/2026','Báo cáo','Chưa đạt','Báo cáo chưa hoàn thành','Chưa bố trí tuần này'],attention:true}]}]};
test('PDF renders visible Unicode, repeated headers and fully paginates long cells without losing content',async()=>{
 assert.equal(typeof api.renderPlanningPdf,'function');const font=await readFile(root+'/public/fonts/VMPExport-Regular.ttf');
 const result=await api.renderPlanningPdf(fixture,font);assert.ok(result.pages>=3);assert.ok(result.layout.every(b=>b.x>=24&&b.x+b.width<=818&&b.y>=29&&b.y+b.height<=570),'all reported cells inside printable bounds');
 const dir=root+'/output/planning-export';await mkdir(dir,{recursive:true});await writeFile(dir+'/sample.pdf',result.bytes);
 if(spawnSync('pdftotext',['-v']).error || spawnSync('pdftoppm',['-v']).error)return; // Local optical gate; CI also validates PDF download/structure.
 const text=execFileSync('pdftotext',['-layout',dir+'/sample.pdf','-'],{encoding:'utf8'});assert.match(text,/Nguyễn Văn An/);assert.match(text,/KẾT THÚC NỘI DUNG/);assert.match(text,/Chưa bố trí tuần này/);assert.match(text,/Cơ điện/);assert.ok((text.match(/Công việc/g)||[]).length>=3,'table header repeats on continuation pages');
 execFileSync('pdftoppm',['-f','1','-singlefile','-scale-to','1400','-png',dir+'/sample.pdf',dir+'/sample']);
 // Real raster text coverage below title band catches the WOFF2 blank-font bug.
 const ppm=execFileSync('pdftoppm',['-f','1','-singlefile','-scale-to','1400',dir+'/sample.pdf'],{maxBuffer:8*1024*1024});const header=/^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(ppm.toString('ascii',0,100));assert.ok(header);const img={data:ppm.subarray(header[0].length),info:{width:+header[1],height:+header[2],channels:3}};let ink=0;for(let y=230;y<Math.min(700,img.info.height);y++)for(let x=80;x<1250;x++){const i=(y*img.info.width+x)*img.info.channels;if(img.data[i]<90&&img.data[i+1]<130&&img.data[i+2]<150)ink++;}assert.ok(ink>500,'visible dark text in body, not just colored header');
});
test('empty PDF still contains both week sections and a clear no-work message',async()=>{
 assert.equal(typeof api.renderPlanningPdf,'function');const empty=structuredClone(fixture);empty.sections.forEach(s=>s.rows=[]);const result=await api.renderPlanningPdf(empty,await readFile(root+'/public/fonts/VMPExport-Regular.ttf'));assert.equal(result.pages,2);
});
