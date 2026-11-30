// Compatibility for the original gas PDFs: source lines and page breaks differ by form.
// Anchors were measured from those PDFs, in top-page points. Both source hashes and
// legacy operation signatures must match; archived layout/template bytes stay intact.
const layoutHashes = {
  "air": "17dc9145cd5925de16d9b793b9fe9f469befd2d34975bd850dd5bf0f81aa9f2f",
  "nitrogen": "1eab96cc78745c9a9be02f59bb8763315f8e20568d75a552b5ed99e7a27eb42e"
};
// Each anchor is [one-based page, glyph x, text baseline]. Remarks is [page, rectangle].
const templates = {
  "air": {
    "bm01": {"sha256":"aabcad85136baf56b19c006c718fd4ed26a9b120b7d4930de897b40241dcbbc1","pages":6,"reviewed_by":[6,33.4,342.9419],"review_date":[6,347.390716,301.0444],"sampled":[6,230.6918,414.0278],"pass":[6,204.338,443.9253],"fail":[6,240.078316,488.7715],"failed_codes":[6,62.65,563.5151],"failed_codes_second":593.4126,"conclusion_date":[6,406.234816,670.2578],"concluded_by":[6,46.1441,700.1553],"remarks":[6,[30.0,205.0,560.0,280.0]]},
    "bm02": {"sha256":"d76022ebc235d1b905f62d2e30b4bb892abfea814655b3b390e1de9c09ec6275","pages":5,"reviewed_by":[4,33.4,588.6533],"review_date":[4,347.390716,546.7559],"sampled":[5,230.6918,243.4919],"pass":[5,204.338,273.3894],"fail":[5,240.078316,318.2356],"failed_codes":[5,62.65,392.9792],"failed_codes_second":422.8767,"conclusion_date":[5,406.234816,484.7734],"concluded_by":[5,46.1441,514.6709],"remarks":[4,[30.0,435.763,560.0,525.7115]]},
    "bm03": {"sha256":"0699f4dcf60ba2858ffcdb834525ad4bbac5cdc0151d1e5531f2be2ac9b9c655","pages":6,"reviewed_by":[5,33.4,560.5618],"review_date":[5,347.390716,518.6643],"sampled":[6,230.6918,226.3008],"pass":[6,204.338,256.1982],"fail":[6,240.078316,301.0444],"failed_codes":[6,62.65,375.7881],"failed_codes_second":405.6855,"conclusion_date":[6,406.234816,482.5312],"concluded_by":[6,46.1441,512.4287],"remarks":[5,[30.0,422.6199,560.0,497.6199]]},
    "bm04": {"sha256":"7441f3499fed912e072fb7b32c3cdaf3bb7818d8b1601e7f2db506426df5af40","pages":7,"reviewed_by":[7,33.4,369.3164],"review_date":[7,347.390716,327.4189],"sampled":[7,230.6918,451.374],"pass":[7,204.338,481.2715],"fail":[7,240.078316,526.1177],"failed_codes":[7,62.65,585.9126],"failed_codes_second":600.8613,"conclusion_date":[7,406.234816,662.7578],"concluded_by":[7,46.1441,692.6553],"remarks":[7,[30.0,246.3233,560.0,306.3745]]},
  },
  "nitrogen": {
    "bm01": {"sha256":"d9bbde9c16047dd9ad57e784e8e5bb2aa8d3d04b1299f70c578ebe69265520f5","pages":5,"reviewed_by":[4,33.4,584.8149],"review_date":[4,347.390716,542.9175],"sampled":[5,230.6918,226.3008],"pass":[5,204.338,256.1982],"fail":[5,240.078316,301.0444],"failed_codes":[5,62.65,375.7881],"failed_codes_second":390.7368,"conclusion_date":[5,406.234816,482.531],"concluded_by":[5,46.1441,512.4285],"remarks":[4,[30.0,461.8218,560.0,521.8731]]},
    "bm02": {"sha256":"c015ec1860652486aaac2662d85d099e244d9517fd3baee3dcc4362ae42f026c","pages":5,"reviewed_by":[4,33.4,462.532],"review_date":[4,347.390716,420.6345],"sampled":[5,230.6918,226.3008],"pass":[5,204.338,256.1982],"fail":[5,240.078316,301.0444],"failed_codes":[5,62.65,375.7881],"failed_codes_second":405.6855,"conclusion_date":[5,406.234816,467.5823],"concluded_by":[5,46.1441,497.4797],"remarks":[4,[30.0,205.0003,560.0,399.5901]]},
    "bm03": {"sha256":"6571a9f392962d0beb22a6831c83a63075fe2f7da5064e4e157707d3c4f2fa5a","pages":4,"reviewed_by":[4,33.4,327.9934],"review_date":[4,347.390716,286.0959],"sampled":[4,230.6918,429.0178],"pass":[4,204.338,458.9153],"fail":[4,240.078316,503.7615],"failed_codes":[4,62.65,578.5049],"failed_codes_second":608.4023,"conclusion_date":[4,406.234816,685.2478],"concluded_by":[4,46.1441,715.1453],"remarks":[4,[30.0,205.0003,560.0,265.0515]]},
    "bm04": {"sha256":"7c56e5f633634d0c136867b248bc0e3410a309ee4f1ac34751b340b2566fc957","pages":6,"reviewed_by":[6,33.4,404.9795],"review_date":[6,347.390716,363.082],"sampled":[6,230.6918,476.0654],"pass":[6,204.338,505.9629],"fail":[6,240.078316,550.8086],"failed_codes":[6,62.65,610.6035],"failed_codes_second":625.5527,"conclusion_date":[6,406.234816,687.4492],"concluded_by":[6,46.1441,717.3467],"remarks":[6,[30.0,222.1914,560.0,342.0376]]},
    "bm05": {"sha256":"95773bcd4acc40e40f8c14a0d8aa6d360995e2abdb7976430f12b28440410c99","pages":4,"reviewed_by":[4,33.4,337.177],"review_date":[4,347.390716,295.2795],"sampled":[4,230.6918,423.2117],"pass":[4,204.338,453.1091],"fail":[4,84.296416,497.9553],"failed_codes":[4,62.65,572.6987],"failed_codes_second":587.6475,"conclusion_date":[4,406.234816,679.4414],"concluded_by":[4,46.1441,709.3389],"remarks":[4,[30.0,229.1326,560.0,274.2351]]},
  },
};
const legacyRects = {
  reviewed_by: [85,302,285,345], review_date: [380,285,550,318],
  sampled: [245,402,545,427], pass: [245,447,545,472], fail: [245,493,545,518],
  failed_codes: [65,548,545,573], concluded_by: [80,675,310,730],
  conclusion_date: [440,650,550,690], remarks: [30,205,560,280],
};
function field(op,form){
  const s=op.source;
  if(s?.type==='summary'&&s.form===form&&['sampled','pass','fail','failed_codes'].includes(s.key))return s.key;
  for(const [stem,type]of [['reviewed_by','meta'],['review_date','metaDate'],['concluded_by','meta'],['conclusion_date','metaDate'],['remarks','meta']])
    if(s?.type===type&&s.key===`${stem}_${form}`)return stem;
  return null;
}
export function gasPrintPages(system,form,pages,templateSha,layoutSha){
  const target=templates[system]?.[form];
  if(!target||target.sha256!==templateSha||layoutHashes[system]!==layoutSha||target.pages!==pages.length)return pages;
  const out=pages.map(page=>({...page,writes:[]}));
  pages.forEach((page,index)=>page.writes.forEach(op=>{
    const key=field(op,form),rect=legacyRects[key],remarks=key==='remarks';
    const legacy=index===pages.length-1&&op.kind==='text'&&rect&&op.baseline==null&&op.fontKey==='times'&&op.size===13&&
      op.align==='left'&&op.valign===(remarks?'top':'middle')&&(op.padding??2)===(remarks?4:2)&&op.lineSpacing===100&&
      op.rect?.length===4&&op.rect.every((value,i)=>value===rect[i]);
    if(!legacy){out[index].writes.push(op);return;}
    const anchor=target[key],destination=anchor[0]-1;
    if(remarks){out[destination].writes.push({...op,rect:[...anchor[1]]});return;}
    const [,x,baseline]=anchor;
    const lineBaselines=key==='failed_codes'&&Number.isFinite(target.failed_codes_second)?[baseline,target.failed_codes_second]:null;
    out[destination].writes.push({...op,rect:[x,baseline-13,rect[2],(lineBaselines?.at(-1)??baseline)+3],padding:0,baseline,...(lineBaselines?{lineBaselines}:{})});
  }));
  return out;
}
