// Features from store reviews (08.12.2026): income tax, paydays, native alarm schedule.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summary,validate,emptyData} from '../dist/core.js';
const s=(x={})=>({id:'s',jobId:'j',label:'Смена',start:'2027-01-15T08:00',end:'2027-01-15T18:00',breakMinutes:0,rateCents:40000,rateMode:'hour',status:'done',...x});
const data=(job={})=>({...emptyData(),jobs:[{id:'j',name:'Завод',color:'#376bda',rates:[{from:'2020-01-01',mode:'hour',cents:40000}],...job}]});

test('НДФЛ 13 %: remaining compares money on the card with net pay',()=>{
  const d=data({taxBps:1300});d.shifts=[s()];d.payments=[{id:'p',jobId:'j',date:'2027-02-05',period:'2027-01',amountCents:300000}];
  const r=summary(d,'2027-01');
  assert.equal(r.earned,400000);assert.equal(r.tax,52000);assert.equal(r.net,348000);assert.equal(r.remaining,48000);
});
test('tax is counted in whole rubles',()=>{
  const d=data({taxBps:1300});d.shifts=[s({rateMode:'shift',rateCents:100150})];
  assert.equal(summary(d,'2027-01').tax,13000);
});
test('bonuses are taxed, deductions lower the base; no tax below zero',()=>{
  const d=data({taxBps:1300});d.shifts=[s()];d.adjustments=[{id:'a',jobId:'j',period:'2027-01',amountCents:100000}];
  assert.equal(summary(d,'2027-01').tax,65000);
  d.adjustments=[{id:'a',jobId:'j',period:'2027-01',amountCents:-900000}];
  assert.equal(summary(d,'2027-01').tax,0);
});
test('jobs without a tax keep the previous result',()=>{
  const d=data();d.shifts=[s()];const r=summary(d,'2027-01');
  assert.equal(r.tax,0);assert.equal(r.net,400000);assert.equal(r.remaining,400000);
});
test('each job uses its own tax; forecast on hand includes plans',()=>{
  const d=data({taxBps:1300});d.jobs.push({id:'k',name:'Подработка',color:'#d63b3b',rates:[{from:'2020-01-01',mode:'hour',cents:40000}],taxBps:0});
  d.shifts=[s(),s({id:'t',jobId:'k',start:'2027-01-16T08:00',end:'2027-01-16T18:00'}),s({id:'u',status:'plan',start:'2027-01-20T08:00',end:'2027-01-20T18:00'})];
  const r=summary(d,'2027-01');
  assert.equal(r.tax,52000);assert.equal(r.forecast,1200000);assert.equal(r.forecastNet,1200000-104000);
  assert.equal(summary(d,'2027-01','k').tax,0);
});
test('tax and paydays are validated',()=>{
  assert.throws(()=>validate(data({taxBps:10001})));
  assert.throws(()=>validate(data({paydays:[{day:32,label:'Аванс'}]})));
  assert.throws(()=>validate(data({paydays:[{day:5,label:''}]})));
  const ok=data({taxBps:1300,paydays:[{day:20,label:'Аванс'},{day:5,label:'Зарплата'}]});
  assert.deepEqual(validate(JSON.parse(JSON.stringify(ok))).jobs[0].paydays,ok.jobs[0].paydays);
});
test('Android schedule: future plans only, lead applied by the app, paydays passed; demo never overwrites',async()=>{
  const sent=[];globalThis.Android={scheduleAlarms:j=>sent.push(JSON.parse(j))};
  const {syncNative}=await import('../dist/pwa.js');
  const far=new Date(Date.now()+3*86400000),iso=x=>new Date(x-x.getTimezoneOffset()*60000).toISOString().slice(0,16);
  const end=new Date(far.getTime()+8*3600000);
  const d=data({paydays:[{day:5,label:'Зарплата'}]});
  d.shifts=[s({status:'plan',start:iso(far),end:iso(end)}),s({id:'old',status:'plan',start:'2025-01-15T08:00',end:'2025-01-15T18:00'}),s({id:'done',start:iso(far),end:iso(end),status:'done'})];
  d.reminders={enabled:true,leadMinutes:60,sound:true,calendarAlarm:true};
  syncNative(d,'demo');assert.equal(sent.length,0);
  syncNative(d,'real');
  assert.equal(sent.length,1);
  assert.deepEqual(sent[0].alarms.map(a=>a.id),['s']);
  assert.equal(sent[0].lead,60);assert.equal(sent[0].sound,true);
  assert.deepEqual(sent[0].paydays,[{day:5,label:'Зарплата',job:''}]);
  assert.deepEqual(sent[0].days[iso(far).slice(0,10)],{c:'#376bda',n:iso(far).slice(11)>='18:00',l:'Смена+'},'widgets get the job colour, a short name and + for a second shift');
  assert.equal(Object.keys(sent[0].days).length,1,'past and cancelled days are not sent');
  syncNative(d,'real');assert.equal(sent.length,1,'unchanged schedule is not sent again');
  d.reminders.enabled=false;syncNative(d,'real');
  assert.deepEqual(sent[1].alarms,[]);assert.equal(sent[1].shifts.length,1,'widget still gets the next shift');
  delete globalThis.Android;
});

import {readFileSync} from 'node:fs';
test('dark theme block is generated and kept by the build',()=>{
  const css=readFileSync(new URL('../dist/style.css',import.meta.url),'utf8');
  assert.match(css,/\/\* dark:begin \*\/.*html\.dark\{color-scheme:dark/s);
  assert.equal(css.split('/* dark:begin */').length,2,'one generated block');
  assert.match(readFileSync(new URL('../scripts/prepare.py',import.meta.url),'utf8'),/dark_theme/);
});

import {personDay} from '../dist/core.js';
test('people schedules: cycles count from the first day, also backwards; weekly ones follow weekdays',()=>{
  const p={id:'p',name:'Оля',color:'#d6873b',pattern:'1/3',start:'2026-12-03',time:'08:00',nightTime:'20:00',hours:24};
  assert.deepEqual(['2026-11-29','2026-12-03','2026-12-04','2026-12-07','2026-12-31'].map(d=>personDay(p,d)),[1,1,0,1,1]);
  assert.deepEqual(['2026-12-07','2026-12-08','2026-12-09','2026-12-13'].map(d=>personDay({...p,pattern:'week',week:'1010100'},d)),[1,0,1,0]);
  assert.deepEqual(['2026-12-11','2026-12-12'].map(d=>personDay({...p,pattern:'5/2'},d)),[1,0]);
  assert.deepEqual(['2026-12-01','2026-12-02','2026-12-03'].map(d=>personDay({...p,start:'2026-12-01',pattern:'custom',custom:'Д Н В'},d)),[1,2,0]);
});
test('people are optional, validated, and never touch money',()=>{
  const d=data();assert.equal(validate(JSON.parse(JSON.stringify(d))).people,undefined);
  const ok={id:'p',name:'Оля',color:'#d6873b',pattern:'2/2',start:'2026-12-01',time:'08:00',nightTime:'20:00',hours:12};
  d.people=[ok];d.shifts=[s()];
  assert.equal(validate(JSON.parse(JSON.stringify(d))).people.length,1);
  assert.equal(summary(d,'2027-01').earned,400000);
  for(const bad of [{hours:25},{name:''},{color:'red'},{pattern:'week',week:'0000000'},{pattern:'custom',custom:'X'},{pattern:'9/9'}])
    assert.throws(()=>validate(JSON.parse(JSON.stringify({...d,people:[{...ok,...bad}]}))));
  assert.throws(()=>validate(JSON.parse(JSON.stringify({...d,people:[ok,ok]}))),/близких/);
});

import {reminderEvents,reminderOptions,leadFor} from '../dist/reminders.js';
test('reminders: own time per shift name, «не напоминать», old settings still valid',()=>{
  const r=reminderOptions({enabled:true,leadMinutes:60,sound:false,calendarAlarm:true,byLabel:{'ночная':120,'подработка':-1}});
  assert.equal(leadFor(r,' Ночная '),120);assert.equal(leadFor(r,'Дневная'),60);assert.equal(leadFor(r,'Подработка'),-1);
  assert.deepEqual(reminderOptions({enabled:true,leadMinutes:30,sound:true,calendarAlarm:false}).byLabel,{});
  assert.throws(()=>reminderOptions({byLabel:{'ночная':5000}}));assert.throws(()=>reminderOptions({leadMinutes:-1}));
  const d=data();const at=Date.now()+5*86400000,iso=x=>new Date(x-new Date(x).getTimezoneOffset()*60000).toISOString().slice(0,16);
  d.shifts=[s({id:'n',label:'Ночная',status:'plan',start:iso(at),end:iso(at+8*3600000)}),s({id:'p',label:'Подработка',status:'plan',start:iso(at+86400000),end:iso(at+90000000)})];
  d.reminders={...r};
  const ev=reminderEvents(d);
  assert.deepEqual(ev.map(x=>[x.shiftId,x.lead]),[['n',120]]);
  assert.equal(validate(JSON.parse(JSON.stringify(d))).reminders.byLabel['ночная'],120);
  d.reminders.byLabel={'x':-2};assert.throws(()=>validate(JSON.parse(JSON.stringify(d))));
});
test('vacation days per year are validated',()=>{
  assert.equal(validate(JSON.parse(JSON.stringify(data({vacationDays:28})))).jobs[0].vacationDays,28);
  assert.throws(()=>validate(data({vacationDays:400})));
});
test('Android: each alarm carries its own lead; quiet hours follow planned shifts',async()=>{
  const sent=[];globalThis.Android={scheduleAlarms:j=>sent.push(JSON.parse(j))};
  const {syncNative}=await import('../dist/pwa.js');
  const at=Date.now()+3*86400000,iso=x=>new Date(x-new Date(x).getTimezoneOffset()*60000).toISOString().slice(0,16);
  const d=data();d.shifts=[s({id:'n',label:'Ночная',status:'plan',start:iso(at),end:iso(at+8*3600000)}),s({id:'d',label:'Дневная',status:'plan',start:iso(at+86400000),end:iso(at+90000000)})];
  d.reminders={enabled:true,leadMinutes:60,sound:true,calendarAlarm:true,byLabel:{'ночная':180},quiet:true};
  syncNative(d,'real');
  const p=sent.at(-1);
  assert.deepEqual(p.alarms.map(a=>[a.id,a.lead]),[['n',180],['d',60]]);
  assert.deepEqual(p.quiet.map(q=>q.id),['n','d']);
  assert.equal(p.days[iso(at).slice(0,10)].l,'Ноч');
  delete globalThis.Android;
});
import {plusInfo,TRIAL_DAYS,PLUS_PRODUCTS} from '../dist/core.js';
test('Смена Плюс: пробный месяц, бесплатная версия, покупка, подарок', ()=>{
  assert.equal(TRIAL_DAYS,30);
  assert.deepEqual(plusInfo({},null,'2027-01-10'),{active:true,kind:'trial',daysLeft:30});
  assert.deepEqual(plusInfo({trialStart:'2027-01-01'},null,'2027-01-10'),{active:true,kind:'trial',daysLeft:21});
  assert.equal(plusInfo({trialStart:'2027-01-01'},null,'2027-01-30').daysLeft,1);
  assert.deepEqual(plusInfo({trialStart:'2027-01-01'},null,'2027-01-31'),{active:false,kind:'free',daysLeft:0});
  assert.equal(plusInfo({trialStart:'2027-03-01'},null,'2027-01-10').daysLeft,30,'часы ушли назад — не больше 30 дней');
  assert.deepEqual(plusInfo({trialStart:'2026-01-01'},{active:true,product:'smena_plus_year'},'2027-01-10'),{active:true,kind:'plus',product:'smena_plus_year'});
  assert.equal(plusInfo({trialStart:'2026-01-01'},{active:false},'2027-01-10').kind,'free');
  assert.equal(plusInfo({trialStart:'2026-01-01',early:true},null,'2027-01-10').kind,'early');
  assert.deepEqual(PLUS_PRODUCTS.map(p=>p.id).sort(),['smena_plus_forever','smena_plus_month','smena_plus_year']);
});
