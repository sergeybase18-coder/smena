import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../dist/sw.js',import.meta.url),'utf8');
function harness({fail='',redirect='',active=false}={}){
 const handlers={},store=new Map(),root='https://example.test/smena/';let online=true,skip=0,claimed=0;
 const caches={async open(name){if(!store.has(name))store.set(name,new Map());const m=store.get(name);return {async put(k,r){m.set(String(k),r)},async match(k){return m.get(String(k))}}},async keys(){return [...store.keys()]},async delete(k){return store.delete(k)}};
 const self={location:{href:root+'sw.js'},registration:{active},addEventListener:(type,fn)=>handlers[type]=fn,async skipWaiting(){skip++},clients:{async claim(){claimed++}}};
 vm.runInNewContext(source,{URL,Request,self,caches,fetch:async req=>{const url=String(req.url||req);if(!online||fail&&url.includes(fail))throw Error('offline');return {ok:true,redirected:!!redirect&&url.includes(redirect),headers:new Headers({'content-type':url.endsWith('.js')?'application/javascript':'text/html'}),clone(){return this},async text(){return '<div id="app"></div><script src="./app.js"></script>'}}}});
 return {handlers,store,caches,root,get skip(){return skip},get claimed(){return claimed},offline(){online=false},async install(){let promise;handlers.install({waitUntil:p=>promise=p});await promise},async activate(){let promise;handlers.activate({waitUntil:p=>promise=p});await promise},async request(path,mode='same-origin'){let promise;handlers.fetch({request:{method:'GET',url:root+path,mode},respondWith:p=>promise=p});return promise===undefined?undefined:await promise}};
}
test('offline install is complete; initial install activates',async()=>{const h=harness();await h.install();assert.equal(h.skip,1);assert.equal([...h.store.values()][0].size,12);assert.ok([...h.store.values()][0].has(h.root+'pwa.js'));});
test('offline reload and modules work without network',async()=>{const h=harness();await h.install();h.offline();assert.ok(await h.request('','navigate'));assert.ok(await h.request('core.js'));assert.ok(await h.request('reminders.js'));});
test('missing asset fails atomic install and removes partial cache',async()=>{const h=harness({fail:'core.js'});await assert.rejects(h.install());assert.equal(h.store.size,0);assert.equal(h.skip,0);});
test('authentication redirect cannot become offline shell',async()=>{const h=harness({redirect:'index.html'});await assert.rejects(h.install());assert.equal(h.store.size,0);});
test('unknown files never receive an HTML fallback',async()=>{const h=harness();await h.install();h.offline();assert.equal(await h.request('missing.js'),undefined);assert.equal(await h.request('smena-source.zip'),undefined);});
test('upgrades wait for explicit action, leave unrelated caches alone',async()=>{const h=harness({active:true});await h.install();assert.equal(h.skip,0);h.handlers.message({data:{type:'ACTIVATE_UPDATE'}});assert.equal(h.skip,1);await h.caches.open('another-app');await h.caches.open('smena-old');await h.activate();assert.ok(h.store.has('another-app'));assert.equal(h.store.has('smena-old'),false);assert.equal(h.claimed,1);});
