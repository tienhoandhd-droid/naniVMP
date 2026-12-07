import type { PlanningReport } from './planningExportModel.ts';
const navy = '17384D', teal = '146C64', amber = 'FFF1D6';
const widths = [48, 25, 23, 17, 18, 16, 27, 30.57, 18.57, 27.14, 27.43];
/** Split by actual Excel wrap width; continue long cells before Excel's 409pt row limit. */
function lines(text: string, width: number): string[] {
  return text.split('\n').flatMap(part => {
    const output: string[] = []; let line = '';
    for (const char of part) {line += char;if (line.length >= width) {output.push(line);line = '';}}
    return [...output, line];
  });
}
export async function buildPlanningWorkbook(report: PlanningReport): Promise<ArrayBuffer> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook(); wb.creator = 'VMP · CPC1 Hà Nội'; wb.created = new Date();
  const overview = wb.addWorksheet('Tổng quan');overview.columns = [{width:34},{width:100}];
  const stats = report.stats;
  for (const row of [['VMP · KẾ HOẠCH TUẦN',report.period],['Thứ Bảy gửi trước',report.sendDate],['Bộ lọc',report.filters],['Xuất lúc (UTC+7)',report.generatedAt],['Kế hoạch tuần',stats.current],['Tuần trước đã đạt mục tiêu',`${stats.achieved}/${stats.previous}`],['Tuần trước chưa đạt',stats.unfinished],['Chưa bố trí tuần này',stats.unscheduled],['Cách đọc kết quả',report.note]]) overview.addRow(row);
  overview.eachRow(row => {row.font={name:'Calibri',size:11,color:{argb:navy}};row.alignment={vertical:'middle',wrapText:true};row.height=row.number===9?75:36;row.getCell(1).font={...row.font,bold:true};});
  overview.getRow(1).font={name:'Calibri',bold:true,size:16,color:{argb:'FFFFFF'}};overview.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:navy}};
  overview.pageSetup={orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0};
  for (const section of report.sections) {
    const ws=wb.addWorksheet(section.title,{views:[{state:'frozen',ySplit:6}],pageSetup:{orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'1:6',margins:{left:.25,right:.25,top:.4,bottom:.4,header:.15,footer:.15}}});
    ws.columns=widths.map(width=>({width}));
    const top=[`VMP · ${section.title.toLocaleUpperCase('vi')}`,section.period,`Xuất lúc: ${report.generatedAt} (UTC+7) · Thứ Bảy gửi: ${report.sendDate}`,report.filters,report.note];
    top.forEach((text,i)=>{ws.mergeCells(i+1,1,i+1,report.headers.length);const cell=ws.getCell(i+1,1);cell.value=text;cell.alignment={wrapText:true,vertical:'middle'};cell.font={name:'Calibri',size:i===0?17:10,bold:i===0,color:{argb:i===0?'FFFFFF':navy}};ws.getRow(i+1).height=[34,25,25,36,52][i];});
    ws.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:navy}};
    ws.addRow(report.headers);ws.getRow(6).font={name:'Calibri',size:11,bold:true,color:{argb:'FFFFFF'}};ws.getRow(6).fill={type:'pattern',pattern:'solid',fgColor:{argb:teal}};ws.getRow(6).height=48;ws.getRow(6).alignment={wrapText:true,vertical:'middle'};
    if(!section.rows.length) {ws.mergeCells(7,1,7,report.headers.length);ws.getCell('A7').value='Không có công việc theo bộ lọc.';ws.getRow(7).height=30;}
    section.rows.forEach((item,index)=>{
      const parts=item.cells.map((text,i)=>lines(text,widths[i]-3));const count=Math.max(...parts.map(p=>p.length));
      for(let start=0;start<count;start+=20){
        const values=parts.map(p=>p.slice(start,start+20).join('\n'));
        const row=ws.addRow(values);row.font={name:'Calibri',size:11,color:{argb:navy}};row.alignment={wrapText:true,vertical:'top'};row.height=Math.min(390,18*Math.min(20,count-start)+12);
        row.fill={type:'pattern',pattern:'solid',fgColor:{argb:item.attention?amber:index%2?'F0F6F7':'FFFFFF'}};
        row.eachCell(cell=>{cell.border={bottom:{style:'hair',color:{argb:'D6E1E7'}}};});
      }
    });
    ws.autoFilter={from:{row:6,column:1},to:{row:ws.rowCount,column:report.headers.length}};
    ws.headerFooter.oddFooter='&LVMP · CPC1 Hà Nội&RTrang &P / &N';
    ws.pageSetup.printArea=`A1:${String.fromCharCode(64+report.headers.length)}${ws.rowCount}`;
  }
  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}
