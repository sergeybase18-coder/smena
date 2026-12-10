import {validate,plusInfo} from './core.js';
import {reminderOptions,reminderEvents,dueReminders,rememberReminder,leadFor} from './reminders.js';
export const OFFLINE_BUNDLE=false;
const pq=s=>document.querySelector(s);
const pe=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hosted=()=>!OFFLINE_BUNDLE&&!globalThis.Android&&/^https?:$/.test(location.protocol)&&globalThis.isSecureContext;
const installed=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
let companion=null,registration=null,installOffer=null,audio=null,started=false,checking=false,updating=false,offlineState='Подготовка офлайн-копии';
function cbutton(name,label){return `<button type="button" class="btn soft small" data-companion="${name}">${label}</button>`;}
// Android app: the page hands its schedule to native alarms and the widget.
const nativeApp=()=>typeof globalThis.Android?.scheduleAlarms==='function';
const PLUS_KEY='smena.plus';
const isoToday=()=>new Date().toLocaleDateString('sv-SE');
function plusState(){try{return JSON.parse(localStorage.getItem(PLUS_KEY)||'null')||{};}catch{return {};}}
function nativePlus(){try{return JSON.parse(globalThis.Android?.plusStatus?.()||'null');}catch{return null;}}
/* Первый запуск версии с Плюсом: начинаем пробный месяц; у кого уже были записи — Плюс навсегда в подарок. */
export function plusInit(){
  if(!nativeApp())return;
  const st=plusState();if(st.trialStart)return;
  let had=false;try{const d=JSON.parse(localStorage.getItem('smena.real.v1')||'null');had=!!(d&&((d.jobs||[]).length||(d.shifts||[]).length));}catch{}
  try{localStorage.setItem(PLUS_KEY,JSON.stringify({trialStart:isoToday(),early:had}));}catch{}
}
/* В браузере оплаты нет — там всё открыто. В приложении: покупка, подарок, пробный месяц или бесплатная версия. */
export function plus(){return nativeApp()?plusInfo(plusState(),nativePlus(),isoToday()):{active:true,kind:'web'};}
export function buyPlus(productId){try{globalThis.Android.buyPlus(productId);return true;}catch{return false;}}
export function restorePlus(){try{globalThis.Android.restorePlus();return true;}catch{return false;}}

let lastNative='';
function nativeStatus(){try{return JSON.parse(globalThis.Android.status())||{};}catch{return {};}}
export function syncNative(data,mode){
  if(!nativeApp()||mode!=='real')return;
  let r;try{r=reminderOptions(data.reminders);}catch{return;}
  const now=Date.now(),jobs=Object.fromEntries(data.jobs.map(j=>[j.id,j])),byStart=(a,b)=>a.start.localeCompare(b.start);
  const plan=data.shifts.filter(s=>s.status==='plan').sort(byStart);
  const open=plus().active;
  const alarms=r.enabled&&open?plan.filter(s=>leadFor(r,s.label)>=0&&Date.parse(s.start)-leadFor(r,s.label)*60000>now).slice(0,40).map(s=>({id:s.id,start:s.start,end:s.end,lead:leadFor(r,s.label),label:s.label,job:jobs[s.jobId]?.name||''})):[];
  const quiet=r.quiet&&open?plan.filter(s=>Date.parse(s.end)>now).slice(0,40).map(s=>({id:s.id,start:s.start,end:s.end})):[];
  const shifts=plan.filter(s=>Date.parse(s.end)>now).slice(0,20).map(s=>({id:s.id,start:s.start,end:s.end,label:s.label,job:jobs[s.jobId]?.name||''}));
  const paydays=!open?[]:data.jobs.flatMap(j=>(j.paydays||[]).map(p=>({day:p.day,label:p.label,job:data.jobs.length>1?j.name:''})));
  // Month widget: colour of each day (first shift's job), from 40 days back to 70 days ahead.
  const from=new Date(now-40*864e5).toLocaleDateString('sv-SE'),to=new Date(now+70*864e5).toLocaleDateString('sv-SE'),days={};
  for(const s of data.shifts){const d=s.start.slice(0,10);if(s.status==='cancelled'||d<from||d>to)continue;const night=s.label.toLowerCase().includes('ноч')||s.start.slice(11)>='18:00';const l=({'дневная':'Дн','ночная':'Ноч','сутки':'Сут','подработка':'Подр'})[s.label.trim().toLowerCase()]||s.label.trim().slice(0,5);if(!days[d])days[d]={c:jobs[s.jobId]?.color||'#71974f',n:night,l};else{days[d].n=days[d].n||night;days[d].l=days[d].l.endsWith('+')?days[d].l:days[d].l+'+';}}
  const payload=JSON.stringify({enabled:r.enabled&&open,lead:r.leadMinutes,sound:r.sound,alarms,shifts:open?shifts:[],paydays,days:open?days:{},quiet,locked:!open});
  if(payload===lastNative)return;lastNative=payload;
  try{globalThis.Android.scheduleAlarms(payload);}catch{}
}
function nativeCard(data,mode){
  const r=reminderOptions(data.reminders),st=nativeStatus(),next=reminderEvents(data).find(x=>x.at>Date.now());
  const row=(title,text,name,label,ok)=>`<div class="setting-row"><div><strong>${title}</strong><p>${text}</p></div>${ok?'<span class="badge">Готово</span>':cbutton(name,label)}</div>`;
  const maker=String(st.maker||'').toLowerCase(),strict=/xiaomi|redmi|poco|huawei|honor|oppo|realme|vivo|oneplus|meizu|samsung/.test(maker);
  return `<section class="card companion-card"><div class="card-head"><h2>Будильник и виджет</h2></div><p class="section-note">Будильник «Смены» звонит, даже если приложение закрыто и экран заблокирован. После перезагрузки телефона расписание восстанавливается само.</p>`
   +`<div class="setting-row"><div><strong>Сигнал перед сменой</strong><p>${r.enabled?`За ${r.leadMinutes} мин.${Object.keys(r.byLabel).length?' (у '+Object.keys(r.byLabel).length+' видов смен своё время)':''} · ${r.sound?'будильник со звуком':'только уведомление'}${r.quiet?' · тишина в смену':''}`:'Выключен'}${mode==='demo'?' · в примере сигналы не ставятся':''}</p>${next&&mode==='real'?`<p>Следующий: ${pe(new Date(next.at).toLocaleString('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}))} · ${pe(next.label)}</p>`:''}</div>${cbutton('settings','Настроить')}</div>`
   +row('Уведомления',st.notifications?'Разрешены':'Не разрешены — без них сигнал не появится','n-notify','Разрешить',st.notifications)
   +row('Точное время',st.exact?'Разрешено':'Не разрешено — сигнал может опоздать на несколько минут','n-exact','Разрешить',st.exact)
   +(st.fullScreen===false?row('Будильник на весь экран','Не разрешено — при заблокированном экране будет только уведомление','n-full','Разрешить',false):'')
   +row('Экономия батареи',st.battery?'Не мешает «Смене»':`Может заглушить будильник${strict?' — на телефонах '+pe(st.maker)+' это частая причина':''}. Также включите «Автозапуск», если он есть в настройках приложения`,'n-battery','Отключить',st.battery)
   +`<div class="setting-row"><div><strong>Мелодия</strong><p>${pe(st.tone||'Стандартный сигнал')} · громкость как у будильника телефона</p></div>${cbutton('n-tone','Выбрать')}</div>`
   +`<div class="setting-row"><div><strong>Проверка</strong><p>Нажмите и заблокируйте экран — через 15 секунд прозвенит</p></div>${cbutton('n-test','Проверить')}</div>`
   +`<div class="setting-row"><div><strong>Виджет «Ближайшая смена»</strong><p>${st.pinWidget?'Добавится на главный экран':'Долгое нажатие на главном экране → Виджеты → «Смена»'}</p></div>${st.pinWidget?cbutton('n-widget','Добавить'):''}</div>`
   +(r.quiet?row('Тишина в смену',st.quiet?'«Не беспокоить» включится в начале смены и выключится в конце':'Нужно разрешение «Доступ к режиму Не беспокоить»','n-quiet','Разрешить',st.quiet):'')
   +`<div class="setting-row"><div><strong>Виджет «Две недели»</strong><p>Эта и следующая неделя со сменами</p></div>${st.pinWidget?cbutton('n-weeks','Добавить'):''}</div>`
   +`<div class="setting-row"><div><strong>Виджет «Месяц»</strong><p>Календарь месяца, дни окрашены цветом работы</p></div>${st.pinWidget?cbutton('n-month','Добавить'):''}</div>`
   +`<div class="setting-row"><div><strong>Календарь телефона</strong><p>Можно также выгрузить смены месяца в календарь.</p></div>${cbutton('calendar','В календарь')}</div></section>`;
}
export function companionCard(data,mode) {
  if(nativeApp())return nativeCard(data,mode);
  const r=reminderOptions(data.reminders),next=reminderEvents(data).find(x=>x.at>Date.now());
  return `<section class="card companion-card"><div class="card-head"><h2>Напоминания и установка</h2><span class="badge" id="pwa-network"></span></div><p class="section-note"><b>Когда «Смена» открыта:</b> покажем напоминание и попробуем воспроизвести звук. Свёрнутую вкладку браузер может приостановить. При закрытом браузере этот сигнал не работает.</p><div class="setting-row"><div><strong>Напоминание о смене</strong><p>${r.enabled?`За ${r.leadMinutes} мин. · звук ${r.sound?'включён, проверьте после открытия':'выключен'}`:'Выключено'}${mode==='demo'?' · в демонстрации автоматические сигналы отключены':''}</p>${next?`<p>Следующее: ${pe(new Date(next.at).toLocaleString('ru-RU'))} · ${pe(next.label)}</p>`:''}</div>${cbutton('settings','Настроить')}</div><div class="setting-row"><div><strong>Уведомления браузера</strong><p id="pwa-permission"></p></div>${cbutton('permission','Разрешить')}</div><div class="setting-row"><div><strong>Звуковой сигнал</strong><p>Проверьте громкость. После открытия приложения браузеру может потребоваться нажатие этой кнопки.</p></div>${cbutton('test','Проверить звук')}</div><div class="setting-row"><div><strong>Когда браузер закрыт</strong><p>Выгрузите смены в календарь телефона и проверьте его напоминания. Поведение зависит от календаря и разрешений. После изменения графика повторите экспорт.</p></div>${cbutton('calendar','В календарь')}</div><div class="setting-row"><div><strong>Значок на экране</strong><p id="pwa-install"></p><p id="pwa-offline"></p></div>${cbutton('install','Установить')}</div><div class="setting-row" id="pwa-update" hidden><div><strong>Доступно обновление</strong><p>Сохраните открытую форму. Записи останутся на этом устройстве.</p></div>${cbutton('update','Обновить')}</div></section>`;
}
function refreshCompanion() {
  if(pq('#pwa-network'))pq('#pwa-network').textContent=OFFLINE_BUNDLE||location.protocol==='file:'?'Автономный файл':navigator.onLine?'Есть сеть':'Без сети';
  if(pq('#pwa-install'))pq('#pwa-install').textContent=installed()?'Открыто как установленное приложение':hosted()?'Chrome / Edge: меню «Установить приложение». iPhone: Safari → Поделиться → На экран «Домой».':'Установка значком доступна у веб-версии по HTTPS';
  if(pq('#pwa-permission'))pq('#pwa-permission').textContent=!hosted()?'В файле доступно сообщение внутри приложения':!('Notification'in window)?'Браузер не поддерживает системные уведомления':Notification.permission==='granted'?'Разрешены. Это не будильник для закрытого браузера':Notification.permission==='denied'?'Запрещены. Измените разрешение в настройках сайта':'Разрешение ещё не запрошено';
  if(pq('#pwa-offline'))pq('#pwa-offline').textContent=hosted()?offlineState:'Этот файл работает без интернета. Его записи хранятся отдельно от веб-сайта.';
  if(pq('#pwa-update'))pq('#pwa-update').hidden=!registration?.waiting;
}
function labelsForReminders(){const seen=new Map();for(const l of ['Дневная','Ночная','Сутки',...companion.data.shifts.map(s=>s.label),...(companion.data.templates||[]).map(t=>t.label)]){const k=String(l||'').trim();if(k&&!seen.has(k.toLowerCase()))seen.set(k.toLowerCase(),k);}return [...seen.values()].slice(0,12);}
function settingsDialog() {
  const r=reminderOptions(companion.data.reminders);
  const native=nativeApp();
  companion.openModal('Напоминания о сменах',`<p class="modal-summary">${native?'Сигнал прозвенит за выбранное время до каждой запланированной смены — даже при закрытом приложении и заблокированном экране.':'Сигнал работает, пока приложение открыто и браузер его не приостановил. Для ночного пробуждения используйте системный будильник телефона.'} В примере с готовыми данными сигналы не ставятся.</p><div class="form-grid"><label class="field">Напоминания<select name="remindEnabled"><option value="no">Выключены</option><option value="yes" ${r.enabled?'selected':''}>Включены</option></select></label><label class="field">За сколько минут<input type="number" min="0" max="1440" step="1" name="lead" value="${r.leadMinutes}" required></label><label class="field">${native?'Как напомнить':'Звуковой сигнал'}<select name="remindSound"><option value="no">${native?'Только уведомление':'Выключен'}</option><option value="yes" ${r.sound?'selected':''}>${native?'Будильник со звуком':'Включён после проверки звука'}</option></select></label><label class="field">Напоминание в экспортируемом календаре<select name="calendarAlarm"><option value="no">Не добавлять</option><option value="yes" ${r.calendarAlarm?'selected':''}>Добавлять при включённых напоминаниях</option></select></label>${native?`<label class="field full">Тишина на время смены<select name="quiet"><option value="no">Не включать</option><option value="yes" ${r.quiet?'selected':''}>Включать «Не беспокоить» с начала до конца смены</option></select><small>Будильники и звонки избранных контактов проходят. Нужно разрешение — его можно дать в «Будильник и виджет».</small></label>`:''}</div><h3 class="form-subtitle">Своё время для разных смен</h3><p class="section-note">Например, к ночной смене — за 2 часа. «Как обычно» — время, указанное выше.</p><div class="form-grid">${labelsForReminders().map((l,i)=>{const v=r.byLabel[l.toLowerCase()];return `<label class="field">${pe(l)}<select name="by-${i}" data-label="${pe(l)}"><option value="">Как обычно</option>${[15,30,45,60,90,120,180,240].map(m=>`<option value="${m}" ${v===m?'selected':''}>За ${m<60?m+' мин':m%60?Math.floor(m/60)+' ч '+m%60+' мин':m/60+' ч'}</option>`).join('')}<option value="-1" ${v===-1?'selected':''}>Не напоминать</option></select></label>`;}).join('')}</div>`,fd=>{
    const byLabel={};pq('#modal-form').querySelectorAll('[data-label]').forEach(el=>{if(el.value!=='')byLabel[el.dataset.label.toLowerCase()]=Number(el.value);});
    const next=reminderOptions({enabled:fd.get('remindEnabled')==='yes',leadMinutes:Number(fd.get('lead')),sound:fd.get('remindSound')==='yes',calendarAlarm:fd.get('calendarAlarm')==='yes',byLabel,quiet:fd.get('quiet')==='yes'});
    if(companion.commit(d=>d.reminders=next,'Настройки напоминаний сохранены')){pq('#modal').close();if(native){if(next.enabled&&!nativeStatus().notifications)globalThis.Android.requestNotifications();return;}if(next.sound)tone();pollReminders();}
  });
}
async function tone() {
  try {const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw Error('unavailable');audio??=new Audio();await audio.resume();if(audio.state!=='running')throw Error('blocked');const base=audio.currentTime;
    for(let i=0;i<3;i++){const o=audio.createOscillator(),g=audio.createGain();o.connect(g);g.connect(audio.destination);o.frequency.value=740;g.gain.setValueAtTime(0,base+i*.3);g.gain.linearRampToValueAtTime(.12,base+i*.3+.02);g.gain.linearRampToValueAtTime(0,base+i*.3+.2);o.start(base+i*.3);o.stop(base+i*.3+.22);}return true;
  }catch{companion.notify('Звук заблокирован или не поддерживается. Проверьте громкость и разрешения браузера');return false;}
}
function showReminder(items,test=false) {
  let panel=pq('#reminder-panel');if(!panel){panel=document.createElement('section');panel.id='reminder-panel';panel.setAttribute('role','alert');document.body.appendChild(panel);}
  panel.innerHTML=`<strong>${test?'Проверка сигнала':'Напоминание о смене'}</strong>${items.map(x=>`<p>${pe(x.label)}${x.start?` · ${pe(new Date(x.start).toLocaleString('ru-RU'))}`:''}${x.late?' · время напоминания уже прошло':''}</p>`).join('')}<button type="button" class="btn soft small" id="dismiss-reminder">Понятно</button>`;pq('#dismiss-reminder').onclick=()=>panel.remove();
}
async function pollReminders() {
  if(nativeApp())return; // the Android app rings natively; no second in-page signal
  if(checking||companion?.mode!=='real'||companion.corrupt)return;checking=true;
  const poll=async()=>{
    let current,seen;try{const raw=localStorage.getItem('smena.real.v1');if(!raw)return;current=validate(JSON.parse(raw));seen=JSON.parse(localStorage.getItem('smena.reminders.sent.v1')||'{}');if(!seen||Array.isArray(seen)||typeof seen!=='object')seen={};}catch{return;}
    const due=dueReminders(current,seen).slice(0,5);if(!due.length)return;
    const visible=document.visibilityState==='visible';let notified=false;
    if(registration&&'Notification'in window&&Notification.permission==='granted'){
      try{for(const x of due)await registration.showNotification('Смена: '+x.label,{body:new Date(x.start).toLocaleString('ru-RU'),tag:x.key,icon:'./icon-192.png',data:{shiftId:x.shiftId}});notified=true;}catch{}
    }
    if(!visible&&!notified)return;
    let next=seen;for(const x of due)next=rememberReminder(next,x.key);try{localStorage.setItem('smena.reminders.sent.v1',JSON.stringify(next));}catch{return;}
    if(visible){showReminder(due);if(reminderOptions(current.reminders).sound&&audio?.state==='running')tone();}
  };
  try{if(navigator.locks?.request)await navigator.locks.request('smena-reminders',{ifAvailable:true},async lock=>{if(lock)await poll();});else await poll();}finally{checking=false;}
}
async function permission() {
  if(!hosted()||!('Notification'in window)){companion.notify('Для системных уведомлений откройте веб-версию по HTTPS');return;}
  try{const p=await Notification.requestPermission();companion.notify(p==='granted'?'Уведомления разрешены':p==='denied'?'Уведомления запрещены. Сообщения внутри приложения останутся':'Разрешение не предоставлено');}catch{companion.notify('Браузер не разрешил уведомления');}refreshCompanion();
}
async function install() {
  if(installed()){companion.notify('Приложение уже открыто отдельным окном');return;}
  if(installOffer){const offer=installOffer;installOffer=null;await offer.prompt();const choice=await offer.userChoice;companion.notify(choice.outcome==='accepted'?'Установка подтверждена браузером':'Установка отменена');return;}
  companion.openModal('Установить «Смену»',`<div class="modal-summary"><p>Откройте веб-версию по HTTPS. В Chrome/Edge: меню → «Установить приложение» или «Добавить на главный экран».</p><p>На iPhone: Safari → «Поделиться» → «На экран Домой».</p><p>Автономный HTML-файл работает без сети, но не устанавливается как PWA. Записи файла и сайта разные: перенесите их через JSON-копию.</p><p>После первого открытия веб-версии дождитесь статуса «Готово без интернета». Установка значком не превращает браузерное напоминание в системный будильник.</p></div>`,null);
}
function updateApp() {
  if(pq('#modal').open){companion.notify('Сначала сохраните или закройте открытую форму');return;}
  if(registration?.waiting){updating=true;registration.waiting.postMessage({type:'ACTIVATE_UPDATE'});}else companion.notify('Обновлений пока нет');
}
async function initCompanion() {
  setInterval(pollReminders,15000);pollReminders();
  window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installOffer=event;refreshCompanion();});
  window.addEventListener('appinstalled',()=>{installOffer=null;refreshCompanion();});
  for(const name of ['online','offline'])window.addEventListener(name,refreshCompanion);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){refreshCompanion();pollReminders();}});
  if(hosted()&&'serviceWorker'in navigator){try{
    registration=await navigator.serviceWorker.register('./sw.js');
    const state=()=>{offlineState=registration.active?'Готово без интернета после первой загрузки':'Загрузка файлов для работы без сети';refreshCompanion();};state();
    registration.addEventListener('updatefound',()=>{const worker=registration.installing;worker?.addEventListener('statechange',()=>{if(worker.state==='installed')state();if(worker.state==='redundant'){offlineState='Офлайн-копия не подготовлена. Сохраните автономный HTML и JSON-копию';refreshCompanion();}});});
    navigator.serviceWorker.addEventListener('controllerchange',()=>{state();if(updating)location.reload();});
    navigator.serviceWorker.addEventListener('message',event=>{if(event.data?.type==='OPEN_SHIFT')companion.openShift(event.data.id);});
    const id=new URLSearchParams(location.search).get('shift');if(id)companion.openShift(id);
    navigator.serviceWorker.ready.then(ready=>{registration=ready;state();}).catch(()=>{});
  }catch{offlineState='Офлайн-копия не подготовлена. Сохраните автономный HTML и JSON-копию';refreshCompanion();}}
}
export function wireCompanion(context) {
  companion=context;
  document.querySelectorAll('[data-companion]').forEach(button=>button.onclick=()=>{
    const actions={settings:settingsDialog,permission,test:async()=>{showReminder([{label:'Тест: здесь появится ваша смена'}],true);await tone();},calendar:()=>context.exportCalendar(),install,update:updateApp,
      'n-notify':()=>globalThis.Android.requestNotifications(),'n-exact':()=>globalThis.Android.openExactAlarmSettings(),'n-full':()=>globalThis.Android.openFullScreenSettings(),
      'n-battery':()=>globalThis.Android.openBatterySettings(),'n-tone':()=>globalThis.Android.pickTone(),
      'n-test':()=>{globalThis.Android.testAlarm();context.notify('Будильник прозвенит через 15 секунд. Можно заблокировать экран');},
      'n-quiet':()=>globalThis.Android.openQuietSettings(),
      'n-weeks':()=>{if(!globalThis.Android.pinWeeksWidget?.())context.notify('Добавьте вручную: долгое нажатие на главном экране → Виджеты → «Смена — две недели»');},
      'n-month':()=>{if(!globalThis.Android.pinMonthWidget?.())context.notify('Добавьте вручную: долгое нажатие на главном экране → Виджеты → «Смена — месяц»');},
      'n-widget':()=>{if(!globalThis.Android.pinWidget())context.notify('Добавьте вручную: долгое нажатие на главном экране → Виджеты → «Смена»');}};
    const k=button.dataset.companion;
    // Будильники, тишина, виджеты и выгрузка в календарь — часть «Смена Плюс».
    if(['settings','calendar','n-test','n-tone','n-quiet','n-weeks','n-month','n-widget'].includes(k)&&context.gate?.(k))return;
    actions[k]?.();
  });
  syncNative(context.data,context.mode);
  refreshCompanion();if(!started){started=true;initCompanion();}
}
