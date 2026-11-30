const text=value=>value==null?'':String(value);
function read(raw,ids){
  const notes=new Map(),general=[];let active=null;
  for(const line of text(raw).split('\n')){
    if(active&&line.startsWith('  ')){notes.set(active,notes.get(active)+'\n'+line.slice(2));continue;}
    const id=ids.find(id=>line.startsWith(id+' - '));
    if(id){const value=line.slice(id.length+3);notes.set(id,notes.has(id)?notes.get(id)+'\n'+value:value);active=id;}
    else{general.push(line);active=null;}
  }
  return {notes,general:general.join('\n').trim()};
}
const entries=(notes,ids)=>ids.flatMap(id=>{const value=text(notes.get(id)).trim();return value?[id+' - '+value.replace(/\n/g,'\n  ')]:[];});
export const pointRemark=(raw,ids,id)=>text(read(raw,ids).notes.get(id)).trim();
export const generalRemark=(raw,ids)=>read(raw,ids).general;
export function withPointRemark(raw,ids,id,value){
  if(!ids.includes(id))throw Error('Điểm nhận xét không thuộc biểu mẫu.');
  const {notes,general}=read(raw,ids);notes.set(id,text(value).trim());
  return [general,...entries(notes,ids)].filter(Boolean).join('\n');
}
export function pointRemarksText(raw,ids,scope=ids){
  const {notes,general}=read(raw,ids),lines=entries(notes,ids.filter(id=>scope.includes(id)));
  return [general?(lines.length?'Nhận xét chung: ':'')+general:'',...lines].filter(Boolean).join('\n');
}
