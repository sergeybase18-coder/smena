export const DEFAULT_REMINDERS={enabled:false,leadMinutes:60,sound:false,calendarAlarm:true};
export function reminderOptions(value={}) {
  const r={...DEFAULT_REMINDERS,...value};
  if(typeof r.enabled!=='boolean'||typeof r.sound!=='boolean'||typeof r.calendarAlarm!=='boolean'||!Number.isInteger(r.leadMinutes)||r.leadMinutes<0||r.leadMinutes>1440)throw Error('Напоминание: от 0 до 1440 минут');
  return r;
}
export function reminderEvents(data,now=Date.now()) {
  const r=reminderOptions(data.reminders);if(!r.enabled)return [];
  return data.shifts.filter(s=>s.status==='plan').map(s=>({key:JSON.stringify([s.id,s.start,r.leadMinutes]),shiftId:s.id,start:Date.parse(s.start),at:Date.parse(s.start)-r.leadMinutes*60000,label:s.label,jobId:s.jobId})).filter(x=>Number.isFinite(x.at)&&x.start>=now-2*3600000).sort((a,b)=>a.at-b.at);
}
export function dueReminders(data,seen={},now=Date.now()) {
  return reminderEvents(data,now).filter(x=>!Object.hasOwn(seen,x.key)&&x.at<=now&&now-x.at<=8*3600000).map(x=>({...x,late:now-x.at>5*60000}));
}
export function rememberReminder(seen,key,now=Date.now()) {
  const next=Object.fromEntries(Object.entries(seen).filter(([,at])=>Number.isFinite(at)&&at>=now-7*86400000));next[key]=now;
  return Object.fromEntries(Object.entries(next).sort((a,b)=>b[1]-a[1]).slice(0,500));
}
