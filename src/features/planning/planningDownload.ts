import type { PlanningReport } from './planningExportModel.ts';
type PdfRenderer = (report: PlanningReport, font: Uint8Array) => Promise<{bytes: Uint8Array}>;
type PdfWindow = Window & {CPC1Pdf?: {renderPlanningPdf?: PdfRenderer}};
let pdfLoad: Promise<PdfRenderer> | undefined;
function loadPdf(): Promise<PdfRenderer> {
  const current=(window as PdfWindow).CPC1Pdf?.renderPlanningPdf;if(current)return Promise.resolve(current);
  if(!pdfLoad) pdfLoad=new Promise<PdfRenderer>((resolve,reject)=>{
    const script=document.createElement('script');
    const fail=()=>{script.remove();reject(new Error('Không tải được bộ xuất PDF. Kiểm tra kết nối và thử lại.'));};
    const timer=setTimeout(fail,20000);
    script.src=new URL('tham-dinh-thuc-te/cloud-pdf.js?v=planning-20261205',document.baseURI).href;
    script.onload=()=>{clearTimeout(timer);const render=(window as PdfWindow).CPC1Pdf?.renderPlanningPdf;render?resolve(render):fail();};
    script.onerror=()=>{clearTimeout(timer);fail();};document.head.append(script);
  }).catch(error=>{pdfLoad=undefined;throw error;});
  return pdfLoad;
}
export async function createPlanningExport(format: 'xlsx'|'pdf',report: PlanningReport,signal: AbortSignal): Promise<Blob> {
  signal.throwIfAborted();
  if(format==='xlsx'){
    const {buildPlanningWorkbook}=await import('./planningWorkbook.ts');const bytes=await buildPlanningWorkbook(report);signal.throwIfAborted();
    return new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  }
  const [render,response]=await Promise.all([loadPdf(),fetch(new URL('fonts/VMPExport-Regular.ttf',document.baseURI),{signal})]);
  if(!response.ok)throw new Error('Không tải được phông chữ PDF. Thử xuất lại.');
  const font=new Uint8Array(await response.arrayBuffer());signal.throwIfAborted();
  const result=await render(report,font);signal.throwIfAborted();return new Blob([Uint8Array.from(result.bytes)],{type:'application/pdf'});
}
