// Money is integer kopecks. Times are local civil minutes, not device elapsed time.
export const VERSION = 1;
export const uid = () => globalThis.crypto?.randomUUID?.() || `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export function money(value) {
  const s = String(value).replace(/\s/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) throw Error('Введите сумму, не больше двух знаков после запятой');
  const neg = s.startsWith('-'), [a,b=''] = s.replace('-', '').split('.');
  const v = Number(a)*100 + Number(b.padEnd(2,'0'));
  if (!Number.isSafeInteger(v) || Math.abs(v)>1e12) throw Error('Слишком большая сумма');
  return neg ? -v : v;
}
export const decimal = cents => (cents/100).toFixed(2);
export function civil(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) throw Error('Укажите дату и время');
  const [,y,mo,d,h,mi] = m.map(Number);
  const n = Date.UTC(y,mo-1,d,h,mi), t = new Date(n);
  if (y<2000 || y>2100 || t.getUTCFullYear()!==y || t.getUTCMonth()!==mo-1 || t.getUTCDate()!==d || h>23 || mi>59) throw Error('Неверная дата или время');
  return n/60000;
}
export const isoMinute = n => new Date(n*60000).toISOString().slice(0,16);
const round = (n,d) => Number((n + d/2n)/d);
// Exact unpaid intervals are subtracted before counting night work.
export function paidSegments(s) {
  const start=civil(s.start),end=civil(s.end),total=end-start;
  if(total<=0||total>4320)throw Error('Конец смены должен быть позже начала; максимум 72 часа');
  if(s.breakMode!==undefined&&!['duration','exact'].includes(s.breakMode))throw Error('Неверный способ учёта перерывов');
  if(s.breakMode!=='exact'){
    const b=Number(s.breakMinutes||0);
    if(!Number.isInteger(b)||b<0||b>=total)throw Error('Неоплачиваемый перерыв должен быть короче смены');
    if(s.breakIntervals?.length)throw Error('Выберите точные интервалы перерывов');
    return {start,end,total,paid:total-b,segments:[[start,end]],exact:false};
  }
  if(s.breakMinutes!==undefined&&s.breakMinutes!==0)throw Error('При точных интервалах общая длительность перерыва должна быть нулевой');
  if(!Array.isArray(s.breakIntervals)||s.breakIntervals.length>24)throw Error('Не больше 24 перерывов');
  const breaks=s.breakIntervals.map(b=>[civil(b.start),civil(b.end)]).sort((a,b)=>a[0]-b[0]);
  let cursor=start,segments=[];
  for(const [a,b] of breaks){
    if(a<start||b>end||a>=b||a<cursor)throw Error('Перерывы должны быть внутри смены и не пересекаться');
    if(a>cursor)segments.push([cursor,a]);cursor=b;
  }
  if(cursor<end)segments.push([cursor,end]);
  const paid=segments.reduce((n,[a,b])=>n+b-a,0);
  if(!paid)throw Error('В смене должно остаться оплачиваемое время');
  return {start,end,total,paid,segments,exact:true};
}
export function minutes(s){return paidSegments(s).paid;}
export function nightSettings(s){
  const n=s.night||{percentBps:0,startMinute:1320,endMinute:360};
  if(!Number.isInteger(n.percentBps)||n.percentBps<0||n.percentBps>100000||!Number.isInteger(n.startMinute)||n.startMinute<0||n.startMinute>1439||!Number.isInteger(n.endMinute)||n.endMinute<0||n.endMinute>1439||n.startMinute===n.endMinute)throw Error('Проверьте ночной период и доплату (0–1000%)');
  return n;
}
function nightOverlap(segments,n){
  let total=0;
  for(const [a,b]of segments){
    for(let d=Math.floor(a/1440)*1440-1440;d<b;d+=1440){
      const from=d+n.startMinute,to=d+n.endMinute+(n.endMinute<n.startMinute?1440:0);
      total+=Math.max(0,Math.min(b,to)-Math.max(a,from));
    }
  }
  return total;
}
const segmentMinutes=xs=>xs.reduce((v,[a,b])=>v+b-a,0);
const clipSegments=(xs,a,b)=>xs.map(([x,y])=>[Math.max(x,a),Math.min(y,b)]).filter(([x,y])=>y>x);
function extraSettings(s,p){
  const h=s.holiday||{dates:[],extraBps:0},o=s.overtime;
  const percent=v=>Number.isInteger(v)&&v>=0&&v<=100000;
  if(!Array.isArray(h.dates)||h.dates.length>4||!percent(h.extraBps)||new Set(h.dates).size!==h.dates.length||h.dates.some(d=>!dateOK(d)||civil(d+'T00:00')>=p.end||civil(d+'T00:00')+1440<=p.start))throw Error('Праздничные даты должны входить в смену; доплата 0–1000%');
  let first=[],rest=[];
  if(o){
    const a=civil(o.start),b=civil(o.end);
    if(a<p.start||b>p.end||a>=b||!Number.isInteger(o.firstMinutes)||o.firstMinutes<0||o.firstMinutes>4320||!percent(o.firstExtraBps)||!percent(o.restExtraBps))throw Error('Проверьте сверхурочный период и проценты доплат');
    let left=o.firstMinutes;
    for(const [x,y]of clipSegments(p.segments,a,b)){const t=Math.min(y,x+left);if(t>x)first.push([x,t]);if(t<y)rest.push([t,y]);left-=t-x;}
  }
  const holiday=h.dates.flatMap(d=>clipSegments(p.segments,civil(d+'T00:00'),civil(d+'T00:00')+1440));
  return {h,o,first,rest,holiday,active:!!(h.dates.length&&h.extraBps||o&&(o.firstExtraBps||o.restExtraBps))};
}
export function shiftCalculation(s){
  const p=paidSegments(s),n=nightSettings(s),x=extraSettings(s,p);
  if(!Number.isSafeInteger(s.rateCents)||s.rateCents<0||s.rateCents>1e12)throw Error('Неверная ставка');
  if(!['hour','shift'].includes(s.rateMode))throw Error('Выберите вид оплаты');
  if((n.percentBps||x.active)&&s.rateMode!=='hour')throw Error('Процентные доплаты доступны при почасовой оплате. Для оплаты за смену укажите итоговую ставку');
  if((n.percentBps||x.active)&&!p.exact&&p.paid!==p.total)throw Error('Для доплат укажите точное время перерывов или нулевой перерыв');
  const nightMinutes=nightOverlap(p.segments,n),baseCents=s.rateMode==='shift'?s.rateCents:round(BigInt(s.rateCents)*BigInt(p.paid),60n);
  const nightCents=n.percentBps?round(BigInt(s.rateCents)*BigInt(nightMinutes)*BigInt(n.percentBps),600000n):0;
  const premium=(min,bps)=>round(BigInt(s.rateCents)*BigInt(min)*BigInt(bps),600000n);
  const overtimeFirstCents=x.o?premium(segmentMinutes(x.first),x.o.firstExtraBps):0;
  const overtimeRestCents=x.o?premium(segmentMinutes(x.rest),x.o.restExtraBps):0;
  const overtimeCents=overtimeFirstCents+overtimeRestCents,holidayCents=premium(segmentMinutes(x.holiday),x.h.extraBps);
  const totalCents=baseCents+nightCents+overtimeCents+holidayCents;
  if(!Number.isSafeInteger(totalCents))throw Error('Слишком большая сумма смены');
  return {paidMinutes:p.paid,nightMinutes,baseCents,nightCents,overtimeCents,holidayCents,overtimeFirstCents,overtimeRestCents,totalCents};
}
export function shiftAmount(s){return shiftCalculation(s).totalCents;}
export function rateAt(job, date) {
  const valid = job.rates.filter(r=>r.from<=date).sort((a,b)=>a.from.localeCompare(b.from));
  if (!valid.length) throw Error('На эту дату ещё не задана ставка. Добавьте её в настройках работы');
  return valid.at(-1);
}
function legacyMonthParts(s) {
  const start = civil(s.start), end = civil(s.end), gross = end-start, paid = minutes(s), total = shiftAmount(s);
  const pieces=[];
  for (let p=start;p<end;) {
    const d=new Date(p*60000);
    const boundary=Date.UTC(d.getUTCFullYear(), d.getUTCMonth()+1,1)/60000;
    const q=Math.min(end,boundary);
    pieces.push({month:isoMinute(p).slice(0,7),grossMinutes:q-p}); p=q;
  }
  // v1: break entered as a duration is allocated proportionally across months.
  let usedMoney=0, usedMinutes=0;
  return pieces.map((p,i)=>{
    const last=i===pieces.length-1;
    const m=last ? paid-usedMinutes : round(BigInt(paid)*BigInt(p.grossMinutes),BigInt(gross));
    const cents=s.rateMode==='shift' ? (i===0?total:0) : last ? total-usedMoney : round(BigInt(total)*BigInt(p.grossMinutes),BigInt(gross));
    usedMoney+=cents; usedMinutes+=m;
    return {month:p.month,minutes:m,cents};
  });
}
// Component allocation uses cumulative rounding: component sums always reconcile.
function allocate(total,weights){const sum=weights.reduce((a,b)=>a+b,0);if(!sum)return weights.map(()=>0);let used=0,cum=0;return weights.map(w=>{cum+=w;const amount=round(BigInt(total)*BigInt(cum),BigInt(sum));const part=amount-used;used=amount;return part;});}
export function monthBreakdown(s){
  const p=paidSegments(s),c=shiftCalculation(s),n=nightSettings(s),x=extraSettings(s,p);
  if(!p.exact&&!n.percentBps&&!x.active)return legacyMonthParts(s).map(x=>({...x,baseCents:x.cents,nightCents:0,nightMinutes:0,overtimeCents:0,holidayCents:0}));
  const pieces=[],firstWeights=[],restWeights=[],holidayWeights=[];
  for(let a=p.start;a<p.end;){
    const d=new Date(a*60000),b=Math.min(p.end,Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)/60000);
    const segments=p.segments.map(([x,y])=>[Math.max(x,a),Math.min(y,b)]).filter(([x,y])=>y>x);
    firstWeights.push(segmentMinutes(clipSegments(x.first,a,b)));restWeights.push(segmentMinutes(clipSegments(x.rest,a,b)));holidayWeights.push(segmentMinutes(clipSegments(x.holiday,a,b)));
    pieces.push({month:isoMinute(a).slice(0,7),minutes:segments.reduce((v,[x,y])=>v+y-x,0),nightMinutes:nightOverlap(segments,n)});a=b;
  }
  const bases=s.rateMode==='shift'?pieces.map((_,i)=>i===0?c.baseCents:0):allocate(c.baseCents,pieces.map(x=>x.minutes));
  const nights=allocate(c.nightCents,pieces.map(x=>x.nightMinutes));
  const first=allocate(c.overtimeFirstCents,firstWeights),rest=allocate(c.overtimeRestCents,restWeights),holidays=allocate(c.holidayCents,holidayWeights);
  return pieces.map((x,i)=>({...x,baseCents:bases[i],nightCents:nights[i],overtimeCents:first[i]+rest[i],holidayCents:holidays[i],cents:bases[i]+nights[i]+first[i]+rest[i]+holidays[i]}));
}
export function monthParts(s){return monthBreakdown(s).map(({month,minutes,cents})=>({month,minutes,cents}));}
export function summary(data, month, jobId='all') {
  const result={earned:0,forecast:0,adjustments:0,paid:0,remaining:0,workedMinutes:0,plannedMinutes:0,workedShifts:0,plannedShifts:0,baseEarned:0,nightEarned:0,overtimeEarned:0,holidayEarned:0};
  const match=x=>jobId==='all'||x.jobId===jobId;
  for (const s of data.shifts.filter(match)) {
    if(s.status==='cancelled') continue;
    const p=monthBreakdown(s).find(p=>p.month===month);
    if(!p) continue;
    if(s.status==='done') {result.baseEarned+=p.baseCents;result.nightEarned+=p.nightCents;result.overtimeEarned+=p.overtimeCents;result.holidayEarned+=p.holidayCents;result.earned+=p.cents; result.workedMinutes+=p.minutes; if(s.start.slice(0,7)===month)result.workedShifts++;}
    else {result.forecast+=p.cents;result.plannedMinutes+=p.minutes;if(s.start.slice(0,7)===month)result.plannedShifts++;}
  }
  result.adjustments=data.adjustments.filter(x=>match(x)&&x.period===month).reduce((a,x)=>a+x.amountCents,0);
  result.paid=data.payments.filter(x=>match(x)&&x.period===month).reduce((a,x)=>a+x.amountCents,0);
  // Income tax (НДФЛ) per job, in whole rubles: what reaches the card is gross minus tax.
  const tax=(cents,j)=>Math.round(Math.max(0,cents)*(j?.taxBps||0)/1e6)*100;
  result.tax=0;result.forecastTax=0;
  for(const j of data.jobs.filter(j=>jobId==='all'||j.id===jobId)){
    const done=data.shifts.filter(s=>s.jobId===j.id&&s.status==='done').reduce((a,s)=>a+(monthBreakdown(s).find(p=>p.month===month)?.cents||0),0);
    const plan=data.shifts.filter(s=>s.jobId===j.id&&s.status==='plan').reduce((a,s)=>a+(monthBreakdown(s).find(p=>p.month===month)?.cents||0),0);
    const adj=data.adjustments.filter(x=>x.jobId===j.id&&x.period===month).reduce((a,x)=>a+x.amountCents,0);
    result.tax+=tax(done+adj,j);result.forecastTax+=tax(done+adj+plan,j);
  }
  result.net=result.earned+result.adjustments-result.tax;
  result.remaining=result.net-result.paid;
  result.forecast+=result.earned+result.adjustments;
  result.forecastNet=result.forecast-result.forecastTax;
  if(Object.values(result).some(v=>!Number.isSafeInteger(v)))throw Error('Итог периода слишком велик для точного расчёта');
  return result;
}
export function upsert(list, value) {const i=list.findIndex(x=>x.id===value.id); if(i<0)list.push(value);else list[i]=value;return list;}
export function overlaps(list, s) {
  if(s.status==='cancelled')return [];
  const a=civil(s.start), b=civil(s.end);
  return list.filter(x=>x.id!==s.id&&x.status!=='cancelled'&&civil(x.start)<b&&civil(x.end)>a);
}
export function emptyData(){return {version:VERSION,jobs:[],shifts:[],payments:[],adjustments:[],templates:[],absences:[]};}
const dateOK = x => typeof x==='string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && (()=>{try{civil(x+'T00:00');return true;}catch{return false;}})();
const periodOK=x=>typeof x==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(x);
export function validate(data) {
  if(!data||data.version!==VERSION)throw Error('Неподдерживаемый формат резервной копии');
  if(data.reminders!==undefined){const r=data.reminders;if(!r||typeof r.enabled!=='boolean'||typeof r.sound!=='boolean'||typeof r.calendarAlarm!=='boolean'||!Number.isInteger(r.leadMinutes)||r.leadMinutes<0||r.leadMinutes>1440||r.quiet!==undefined&&typeof r.quiet!=='boolean'||r.byLabel!==undefined&&(!r.byLabel||typeof r.byLabel!=='object'||Array.isArray(r.byLabel)||Object.keys(r.byLabel).length>20||Object.entries(r.byLabel).some(([k,v])=>!k||k.length>150||!Number.isInteger(v)||v<-1||v>1440)))throw Error('Некорректные настройки напоминаний');}
  // Optional additive fields keep v1 backups compatible.
  data.templates ??= []; data.absences ??= [];
  for(const key of ['jobs','shifts','payments','adjustments','templates','absences']){
    if(!Array.isArray(data[key])||data[key].length>30000)throw Error('Некорректная копия данных');
    const ids=new Set();
    for(const x of data[key]){if(!x||typeof x.id!=='string'||!x.id||ids.has(x.id))throw Error('В копии повторяются или отсутствуют идентификаторы');ids.add(x.id);}
  }
  const jobs=new Set(data.jobs.map(x=>x.id));
  for(const j of data.jobs){
    if(typeof j.name!=='string'||!j.name.trim()||j.name.length>150||!/^#[0-9a-f]{6}$/i.test(j.color)||!Array.isArray(j.rates)||!j.rates.length)throw Error('Проверьте данные работ');
    const dates=new Set();
    if(j.taxBps!==undefined&&(!Number.isInteger(j.taxBps)||j.taxBps<0||j.taxBps>10000))throw Error('Налог: от 0 до 100%');
    if(j.vacationDays!==undefined&&(!Number.isInteger(j.vacationDays)||j.vacationDays<0||j.vacationDays>366))throw Error('Отпуск: от 0 до 366 дней в год');
    if(j.paydays!==undefined&&(!Array.isArray(j.paydays)||j.paydays.length>4||j.paydays.some(d=>!d||!Number.isInteger(d.day)||d.day<1||d.day>31||typeof d.label!=='string'||!d.label.trim()||d.label.length>40)))throw Error('Проверьте дни выплат');
    for(const r of j.rates){if(!dateOK(r.from)||dates.has(r.from)||!['hour','shift'].includes(r.mode)||!Number.isSafeInteger(r.cents)||r.cents<0||r.cents>1e12)throw Error('Проверьте историю ставок');dates.add(r.from);}
  }
  for(const x of [...data.shifts,...data.payments,...data.adjustments])if(!jobs.has(x.jobId))throw Error('Запись ссылается на отсутствующую работу');
  for(const s of data.shifts){if(!['plan','done','cancelled'].includes(s.status)||typeof s.label!=='string'||s.label.length>150||typeof(s.note||'')!=='string')throw Error('Неверная запись смены');shiftAmount(s);}
  for(const x of [...data.payments,...data.adjustments])if(!dateOK(x.date)||!periodOK(x.period)||!Number.isSafeInteger(x.amountCents)||Math.abs(x.amountCents)>1e12||typeof x.label!=='string'||x.label.length>300)throw Error('Неверная денежная операция');
  for(const x of data.payments)if(x.amountCents<=0)throw Error('Выплата должна быть больше нуля');
  for(const t of data.templates){
    if(!jobs.has(t.jobId)||typeof t.name!=='string'||!t.name.trim()||t.name.length>150||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.time)||!Number.isInteger(t.durationMinutes)||t.durationMinutes<1||t.durationMinutes>4320||!Number.isInteger(t.breakMinutes)||t.breakMinutes<0||t.breakMinutes>=t.durationMinutes)throw Error('Неверный шаблон смены');
  }
  for(const t of data.templates)if(t.breakMode==='exact'||t.night){
    const start='2027-01-01T'+t.time,base=civil(start);
    shiftCalculation({start,end:isoMinute(base+t.durationMinutes),breakMode:t.breakMode,breakMinutes:t.breakMode==='exact'?0:t.breakMinutes,breakIntervals:t.breakOffsets?.map(b=>({start:isoMinute(base+b.start),end:isoMinute(base+b.end)})),rateMode:'hour',rateCents:0,night:t.night});
    if(t.breakMode==='exact'&&(!Array.isArray(t.breakOffsets)||t.breakOffsets.some(b=>!Number.isInteger(b.start)||!Number.isInteger(b.end))))throw Error('Неверные перерывы шаблона');
  }
  for(const a of data.absences){
    if(!jobs.has(a.jobId)||!['vacation','sick','off','trip'].includes(a.type)||!dateOK(a.startDate)||!dateOK(a.endDate)||a.endDate<a.startDate||civil(a.endDate+'T00:00')-civil(a.startDate+'T00:00')>366*1440||typeof(a.note||'')!=='string'||(a.note||'').length>2000)throw Error('Проверьте период отсутствия');
  }
  // Schedules of other people: view only, no money. Optional, so older backups stay valid.
  if(data.people!==undefined){
    if(!Array.isArray(data.people)||data.people.length>20)throw Error('Проверьте графики близких');
    const ids=new Set();
    for(const p of data.people){
      if(!p||typeof p.id!=='string'||!p.id||ids.has(p.id)||typeof p.name!=='string'||!p.name.trim()||p.name.length>60||!/^#[0-9a-f]{6}$/i.test(p.color)||!dateOK(p.start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.nightTime)||!Number.isInteger(p.hours)||p.hours<1||p.hours>24)throw Error('Проверьте графики близких');
      ids.add(p.id);personSeq(p);
    }
  }
  return data;
}
const PERSON_PATTERNS={'2/2':[1,1,0,0],'3/3':[1,1,1,0,0,0],'1/3':[1,0,0,0],'daynight':[1,2,0,0]};
/** The repeating sequence of a person's schedule; weekly ones are Monday-based. 1 = day, 2 = night, 0 = off. */
export function personSeq(p){
  if(p.pattern==='5/2')return {weekly:true,seq:[1,1,1,1,1,0,0]};
  if(p.pattern==='week'){if(!/^[01]{7}$/.test(p.week||'')||!p.week.includes('1'))throw Error('Проверьте дни недели');return {weekly:true,seq:p.week.split('').map(Number)};}
  if(p.pattern==='custom'){const seq=String(p.custom||'').toUpperCase().replace(/[\s,;]+/g,'').split('').map(c=>({'Д':1,'Н':2,'В':0}[c]));if(!seq.length||seq.length>120||seq.some(x=>x===undefined)||!seq.some(Boolean))throw Error('Проверьте свой цикл');return {weekly:false,seq};}
  if(!PERSON_PATTERNS[p.pattern])throw Error('Проверьте график');return {weekly:false,seq:PERSON_PATTERNS[p.pattern]};
}
/** Whether a person works on a date: 0 off, 1 day, 2 night; works before the first day too. */
export function personDay(p,date){
  const {weekly,seq}=personSeq(p),days=Math.round((civil(date+'T00:00')-civil(p.start+'T00:00'))/1440);
  const i=weekly?(new Date(date+'T12:00').getDay()+6)%7:((days%seq.length)+seq.length)%seq.length;
  return seq[i];
}
export const clone = x => JSON.parse(JSON.stringify(x));
export function cycleDates(start, pattern, count) {
  const patterns={'2/2':[1,1,0,0],'3/3':[1,1,1,0,0,0],'5/2':[1,1,1,1,1,0,0],'1/3':[1,0,0,0],'daynight':[1,2,0,0]};
  let p=patterns[pattern];
  if(Array.isArray(pattern))p=pattern;
  if(!p||!p.length||p.length>120||p.some(x=>![0,1,2].includes(x))||!p.some(Boolean))throw Error('Цикл: Д — день, Н — ночь, В — выходной; максимум 120 дней');
  if(!Number.isInteger(count)||count<1||count>366)throw Error('Период от 1 до 366 дней');
  const n=civil(start+'T00:00');
  return Array.from({length:count},(_,i)=>({date:isoMinute(n+i*1440).slice(0,10),type:p[i%p.length]})).filter(x=>x.type);
}

export const absenceLabels={vacation:'Отпуск',sick:'Больничный',off:'Выходной',trip:'Командировка'};
export function onAbsence(data, jobId, start, end) {
  return (data.absences||[]).some(a=>a.jobId===jobId&&civil(a.startDate+'T00:00')<civil(end)&&civil(isoMinute(civil(a.endDate+'T00:00')+1440))>civil(start));
}
export function copyShift(data, source, dates) {
  if(!Array.isArray(dates)||!dates.length||dates.length>93)throw Error('Выберите от 1 до 93 дат');
  const j=data.jobs.find(j=>j.id===source.jobId);if(!j)throw Error('Работа не найдена');
  const span=civil(source.end)-civil(source.start), added=[], skipped=[];
  for(const date of [...new Set(dates)].sort()){
    const start=date+'T'+source.start.slice(11), end=isoMinute(civil(start)+span), rr=rateAt(j,date);
    const delta=civil(start)-civil(source.start);
    const s={...source,id:uid(),start,end,rateCents:rr.cents,rateMode:rr.mode,status:'plan'};
    delete s.overtime;delete s.holiday;
    if(source.breakMode==='exact')s.breakIntervals=source.breakIntervals.map(b=>({start:isoMinute(civil(b.start)+delta),end:isoMinute(civil(b.end)+delta)}));
    if(rr.mode==='shift'&&s.night)s.night={...s.night,percentBps:0};
    if(overlaps([...data.shifts,...added],s).length||onAbsence(data,s.jobId,start,end)){skipped.push(date);continue;}
    shiftAmount(s);added.push(s);
  }
  return {added,skipped};
}
export function calendarICS(data, month, jobId='all') {
  const esc=x=>String(x).replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/[,;]/g,'\\$&').replace(/\r/g,'');
  // RFC 5545 folds UTF-8 content lines at <=75 octets, without splitting characters.
  const fold=line=>{let out='',part='',bytes=0;for(const c of line){const n=new TextEncoder().encode(c).length;if(bytes+n>75){out+=part+'\r\n';part=' ';bytes=1;}part+=c;bytes+=n;}return out+part;};
  const compact=x=>x.replace(/[-:]/g,'')+'00';
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Smena//Calendar 0.2//RU','CALSCALE:GREGORIAN','METHOD:PUBLISH'];
  for(const s of data.shifts.filter(s=>s.status!=='cancelled'&&(jobId==='all'||s.jobId===jobId)&&monthParts(s).some(p=>p.month===month))){
    lines.push('BEGIN:VEVENT','UID:'+esc(s.id)+'@smena.local','DTSTAMP:20261203T000000Z','DTSTART:'+compact(s.start),'DTEND:'+compact(s.end),'SUMMARY:'+esc(s.label+' · '+data.jobs.find(j=>j.id===s.jobId)?.name),'DESCRIPTION:'+esc((s.status==='done'?'Отработана':'План')+(s.note?'\n'+s.note:'')),'END:VEVENT');
    if(data.reminders?.enabled&&data.reminders.calendarAlarm&&s.status==='plan'){lines.pop();lines.push('BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:Напоминание о смене','TRIGGER:-PT'+Math.max(0,data.reminders.byLabel?.[s.label.trim().toLowerCase()]??data.reminders.leadMinutes)+'M','END:VALARM','END:VEVENT');}
  }
  // Floating local times preserve the wall-clock shift times the user entered.
  for(const a of (data.absences||[]).filter(a=>(jobId==='all'||a.jobId===jobId)&&a.startDate.slice(0,7)<=month&&a.endDate.slice(0,7)>=month)){
    lines.push('BEGIN:VEVENT','UID:'+esc(a.id)+'@smena.local','DTSTAMP:20261203T000000Z','DTSTART;VALUE=DATE:'+a.startDate.replaceAll('-',''),'DTEND;VALUE=DATE:'+isoMinute(civil(a.endDate+'T00:00')+1440).slice(0,10).replaceAll('-',''),'SUMMARY:'+esc(absenceLabels[a.type]+' · '+data.jobs.find(j=>j.id===a.jobId)?.name),'DESCRIPTION:'+esc(a.note||''),'END:VEVENT');
  }
  return [...lines,'END:VCALENDAR'].map(fold).join('\r\n')+'\r\n';
}

/* «Смена Плюс»: месяц всего бесплатно, потом календарь, график и расчёт по одной работе — бесплатно, остальное — Плюс. */
export const TRIAL_DAYS=30;
export const PLUS_PRODUCTS=[
  {id:'smena_plus_year',title:'Год',price:'990 ₽',note:'82 ₽ в месяц — выгоднее всего',main:true},
  {id:'smena_plus_month',title:'Месяц',price:'199 ₽',note:'в месяц, отмена в любой момент'},
  {id:'smena_plus_forever',title:'Навсегда',price:'1 990 ₽',note:'один платёж, без подписки'}
];
export function plusInfo(state,native,todayIso){
  if(native&&native.active)return {active:true,kind:'plus',product:String(native.product||'')};
  if(state&&state.early)return {active:true,kind:'early'};
  const start=state&&/^\d{4}-\d{2}-\d{2}$/.test(state.trialStart||'')?state.trialStart:null;
  if(!start)return {active:true,kind:'trial',daysLeft:TRIAL_DAYS};
  const used=Math.max(0,Math.round((Date.parse(todayIso+'T12:00')-Date.parse(start+'T12:00'))/864e5));
  const left=TRIAL_DAYS-used;
  return left>0?{active:true,kind:'trial',daysLeft:left}:{active:false,kind:'free',daysLeft:0};
}
