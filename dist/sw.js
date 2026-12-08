const CACHE='smena-v1.1.0-fa958286b085';
const ROOT=new URL('./',self.location.href);
const ASSETS=['./','./index.html','./style.css','./app.js','./core.js','./reminders.js','./pwa.js','./icon.svg','./icon-192.png','./icon-512.png','./icon-maskable.png','./manifest.webmanifest'];
const URLS=ASSETS.map(p=>new URL(p,ROOT).href);
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  try{
    const responses=await Promise.all(URLS.map(async url=>{
      const r=await fetch(new Request(url,{cache:'reload',credentials:'same-origin'}));
      if(!r.ok||r.redirected)throw Error('Asset unavailable');
      if(url===ROOT.href||url.endsWith('/index.html')){const body=await r.clone().text();if(!body.includes('id="app"')||!body.includes('src="./app.js"'))throw Error('Not app shell');}
      else if(url.endsWith('.js')&&!(r.headers.get('content-type')||'').includes('javascript'))throw Error('Not JavaScript');
      return r;
    }));
    await Promise.all(URLS.map((url,i)=>cache.put(url,responses[i])));
  }catch(error){await caches.delete(CACHE);throw error;}
  if(!self.registration.active)await self.skipWaiting();
})()));
self.addEventListener('message',event=>{if(event.data?.type==='ACTIVATE_UPDATE')self.skipWaiting();});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('smena-')&&key!==CACHE)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);if(url.origin!==ROOT.origin||!url.href.startsWith(ROOT.href))return;
  if(event.request.mode==='navigate'&&(url.pathname===ROOT.pathname||url.pathname===ROOT.pathname+'index.html')){
    event.respondWith(caches.open(CACHE).then(async c=>(await c.match(ROOT.href))||fetch(event.request)));return;
  }
  if(URLS.includes(url.href))event.respondWith(caches.open(CACHE).then(async c=>(await c.match(url.href))||fetch(event.request)));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true}),client=windows.find(c=>c.url.startsWith(ROOT.href));
    if(client){await client.focus();client.postMessage({type:'OPEN_SHIFT',id:event.notification.data?.shiftId});}
    else await self.clients.openWindow(new URL('./?shift='+encodeURIComponent(event.notification.data?.shiftId||''),ROOT).href);
  })());
});
