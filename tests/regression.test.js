// Regressions found in the 1.1 audit. UI flows are covered end-to-end by scripts/browser_check.py (Playwright + Chrome);
// these Node checks keep the fixes and the build from silently drifting.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const dist=new URL('../dist/',import.meta.url),read=(n)=>readFileSync(new URL(n,dist));
const css=read('style.css').toString(),app=read('app.js').toString(),offline=read('Smena_Offline.html').toString();
test('undo button in a shown toast receives taps (toast itself stays click-through)',()=>{
  assert.match(css,/#toast\{[^}]*pointer-events:none/);
  assert.match(css,/#toast\.show \.toast-action\{pointer-events:auto/);
});
test('narrow phones: single shell column and stat tiles may shrink below content width',()=>{
  assert.match(css,/@media\(max-width:850px\)\{\.shell\{grid-template-columns:minmax\(0,1fr\)\}/);
  assert.match(css,/\.stats\{display:grid;grid-template-columns:repeat\(3,1fr\)/); // desktop keeps content-sized tiles
  assert.match(css,/@media\(max-width:600px\)\{\.monthbar \.filter\{[^}]*\}\.stats\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\.stats>\.stat:nth-child\(3\):last-child\{grid-column:1\/-1\}\.stat strong\{white-space:normal/); // phones: values wrap, never clip
  assert.match(css,/\.monthbar \.filter\{min-width:0/);
});
test('restore from file over damaged storage bypasses only the known damaged copy',()=>{
  assert.match(app,/replacing=replacingCorrupt!==null&&stored===replacingCorrupt/);
  assert.match(app,/if\(!replacing\)localStorage\.setItem\(key\(\)\+'\.previous'/);
  assert.match(app,/replacingCorrupt=previousRaw;[^]*finally\{replacingCorrupt=null;\}/);
  assert.match(app,/if\(rawCorrupt\)localStorage\.setItem\(key\(\)\+'\.damaged',rawCorrupt\)/);
});
test('no <datalist>: Android WebView shows it as a tiny popup with only matching items',()=>{
  assert.doesNotMatch(app,/<datalist/);
  assert.match(app,/data-pick-for=/);
  assert.match(css,/\.form-grid>\.field\{align-content:start\}/);
});
test('new shift rate follows its start date until typed by hand',()=>{
  assert.match(app,/f\.elements\.start\.addEventListener\('input',\(\)=>\{if\(rateTouched\)return;try\{const rr=rateAt\(/);
});
test('build is current: SW cache id hashes the shell, offline file carries the fixes',()=>{
  const h=createHash('sha256');
  for(const n of ['index.html','app.js','core.js','reminders.js','pwa.js','style.css','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png','icon-maskable.png']){h.update(n);h.update(read(n));}
  assert.ok(read('sw.js').toString().includes(`smena-v1.1.0-${h.digest('hex').slice(0,12)}`),'run scripts/prepare.py');
  assert.ok(offline.includes('replacingCorrupt')&&offline.includes('#toast.show .toast-action'),'run scripts/offline.py');
});
test('offline file: the bundled modules compile together (no clashing top-level names)',async()=>{
  const {Script}=await import('node:vm');
  const scripts=[...offline.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).filter(x=>x.trim());
  assert.ok(scripts.length);
  for(const code of scripts)assert.doesNotThrow(()=>new Script(code));
});
