import {validate} from './core.js';
import {reminderOptions,reminderEvents,dueReminders,rememberReminder} from './reminders.js';
export const OFFLINE_BUNDLE=false;
const pq=s=>document.querySelector(s);
const pe=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hosted=()=>!OFFLINE_BUNDLE&&!globalThis.Android&&/^https?:$/.test(location.protocol)&&globalThis.isSecureContext;
const installed=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
let companion=null,registration=null,installOffer=null,audio=null,started=false,checking=false,updating=false,offlineState='Подготовка офлайн-копии';
function cbutton(name,label){return `<button type="button" class="btn soft small" data-companion="${name}">${label}</button>`;}
export function companionCard(data,mode) {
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
function settingsDialog() {
  const r=reminderOptions(companion.data.reminders);
  companion.openModal('Напоминания о сменах',`<p class="modal-summary">Сигнал работает, пока приложение открыто и браузер его не приостановил. Для ночного пробуждения используйте системный будильник телефона. В демонстрации автоматические сигналы отключены.</p><div class="form-grid"><label class="field">Напоминания<select name="remindEnabled"><option value="no">Выключены</option><option value="yes" ${r.enabled?'selected':''}>Включены</option></select></label><label class="field">За сколько минут<input type="number" min="0" max="1440" step="1" name="lead" value="${r.leadMinutes}" required></label><label class="field">Звуковой сигнал<select name="remindSound"><option value="no">Выключен</option><option value="yes" ${r.sound?'selected':''}>Включён после проверки звука</option></select></label><label class="field">Напоминание в экспортируемом календаре<select name="calendarAlarm"><option value="no">Не добавлять</option><option value="yes" ${r.calendarAlarm?'selected':''}>Добавлять при включённых напоминаниях</option></select></label></div>`,fd=>{
    const next=reminderOptions({enabled:fd.get('remindEnabled')==='yes',leadMinutes:Number(fd.get('lead')),sound:fd.get('remindSound')==='yes',calendarAlarm:fd.get('calendarAlarm')==='yes'});
    if(companion.commit(d=>d.reminders=next,'Настройки напоминаний сохранены')){pq('#modal').close();if(next.sound)tone();pollReminders();}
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
    const actions={settings:settingsDialog,permission,test:async()=>{showReminder([{label:'Тест: здесь появится ваша смена'}],true);await tone();},calendar:()=>context.exportCalendar(),install,update:updateApp};
    actions[button.dataset.companion]?.();
  });
  refreshCompanion();if(!started){started=true;initCompanion();}
}
