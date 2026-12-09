export const DEFAULT_REMINDERS={enabled:false,leadMinutes:60,sound:false,calendarAlarm:true,byLabel:{},quiet:false};
const okLead=(v,off)=>Number.isInteger(v)&&(v>=0&&v<=1440||off&&v===-1);
export function reminderOptions(value={}) {
  const r={...DEFAULT_REMINDERS,...value};
  if(typeof r.enabled!=='boolean'||typeof r.sound!=='boolean'||typeof r.calendarAlarm!=='boolean'||typeof r.quiet!=='boolean'||!okLead(r.leadMinutes))throw Error('Напоминание: от 0 до 1440 минут');
  if(!r.byLabel||typeof r.byLabel!=='object'||Array.isArray(r.byLabel)||Object.keys(r.byLabel).length>20||Object.entries(r.byLabel).some(([k,v])=>!k||k.length>150||!okLead(v,true)))throw Error('Проверьте напоминания по видам смен');
  return r;
}
/** Minutes before this shift; a shift name can have its own time (-1 = no reminder). */
export function leadFor(r,label){const v=r.byLabel?.[String(label).trim().toLowerCase()];return v===undefined?r.leadMinutes:v;}
export function reminderEvents(data,now=Date.now()) {
  const r=reminderOptions(data.reminders);if(!r.enabled)return [];
  return data.shifts.filter(s=>s.status==='plan'&&leadFor(r,s.label)>=0).map(s=>{const lead=leadFor(r,s.label);return {key:JSON.stringify([s.id,s.start,lead]),shiftId:s.id,start:Date.parse(s.start),at:Date.parse(s.start)-lead*60000,lead,label:s.label,jobId:s.jobId};}).filter(x=>Number.isFinite(x.at)&&x.start>=now-2*3600000).sort((a,b)=>a.at-b.at);
}
export function dueReminders(data,seen={},now=Date.now()) {
  return reminderEvents(data,now).filter(x=>!Object.hasOwn(seen,x.key)&&x.at<=now&&now-x.at<=8*3600000).map(x=>({...x,late:now-x.at>5*60000}));
}
export function rememberReminder(seen,key,now=Date.now()) {
  const next=Object.fromEntries(Object.entries(seen).filter(([,at])=>Number.isFinite(at)&&at>=now-7*86400000));next[key]=now;
  return Object.fromEntries(Object.entries(next).sort((a,b)=>b[1]-a[1]).slice(0,500));
}
