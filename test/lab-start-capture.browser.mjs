import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const source=await readFile(new URL('../js/lab-start-capture.js',import.meta.url),'utf8');
const game=await readFile(new URL('../js/game.js',import.meta.url),'utf8');
const app=source.slice(source.indexOf('  let playCounter;'),source.indexOf('  return {record:recordLabStart};'));
const hook=game.slice(game.indexOf('function startGameAfterCountdown()'),game.indexOf('function flashWrong()'));
const lab=await readFile(process.env.FIXTURE_LAB_PLAY_START,'utf8');
const backup=await readFile(process.env.FIXTURE_LAB_PLAY_BACKUP,'utf8');
assert.equal(createHash('sha256').update(lab).digest('hex'),'987ae1e467983999223a622865c4a8c4d2b36fce11c7df3a9d7641ee6eac21de');
assert.equal(createHash('sha256').update(backup).digest('hex'),'b95c34eabd87197fe8a906b636b831086715a5c5a8b8b6f808cf239d44fef680');
const root='https://chameleonjp-lab.github.io';
const at=Date.parse('2026-12-09T14:59:59Z');
const sent=[];
const client=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
try {
 const c=await client.newContext({serviceWorkers:'block'});
 let blocked=true, loads=0;
 await c.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!==root)return r.abort();
   if(u.pathname==='/chameleonjp_lab/play-start.js'){
     loads++;if(blocked)return r.fulfill({status:503,body:'asset unavailable'});
     const body=lab.replace(/const path = .*;/,"const path = '/fixture-rpc/';").replace(/const publishableKey = .*;/,"const publishableKey = 'fixture';");
     return r.fulfill({body,contentType:'application/javascript'});
   }
   if(u.pathname==='/chameleonjp_lab/play-start-backup.mjs')return r.fulfill({body:backup,contentType:'application/javascript'});
   if(u.pathname==='/fixture-rpc/lab_record_play_start_v1'){
     sent.push(r.request().postDataJSON());return r.fulfill({json:true});
   }
   if(u.pathname==='/iroate/')return r.fulfill({contentType:'text/html',body:`<!doctype html><script type="module">
     const flags=new URLSearchParams(location.search);
     Date.now=()=>${at}+(flags.has('deny')?172800000:0)+(flags.has('later')?61000:0);
     if(flags.has('deny')){
       const original=Storage.prototype.setItem;
       Storage.prototype.setItem=function(k,v){
         if(k.startsWith('chameleonjp-lab:play-start')) throw new DOMException('denied','QuotaExceededError');
         return original.call(this,k,v);
       };
     }
     const currentPlayerName='Fixture',guestPlays={record(){throw Error('named game must not start anonymous counter')}};
     let currentQuestions,currentIndex,isGameActive,startTime,timerFrameId,guestStartId,guestCountStatus;
     function createGameQuestions(){return [];} function renderQuestion(){}
     function showScreen(){} function updateTimer(){} const soundEffects={play(){}};
     ${app}
     const labStartCapture={record:recordLabStart};
     ${hook}
     window.startTheFixture=startGameAfterCountdown;
   </script>`});
   return r.abort();
 });
 const first=await c.newPage();await first.goto(root+'/iroate/');await first.waitForFunction(()=>window.startTheFixture);
 let keys=await first.evaluate(()=>Object.keys(localStorage));
 assert.deepEqual(keys,[]);
 assert.deepEqual(await first.evaluate(()=>indexedDB.databases()),[],'opening an empty home must not create a database');
 assert.equal(loads,0);
 await first.evaluate(()=>startTheFixture());await first.waitForFunction(()=>Object.keys(localStorage).some(k=>k.startsWith('chameleonjp-lab:play-start:v1:')));
 const disk=await first.evaluate(()=>{
   const key=Object.keys(localStorage).find(k=>k.startsWith('chameleonjp-lab:play-start:v1:'));
   return JSON.parse(localStorage.getItem(key));
 });
 assert.equal(disk.slug,'iroate');
 assert.equal(disk.time,at);
 assert.equal(sent.length,0);
 for(let i=0;i<30&&!loads;i++)await new Promise(r=>setTimeout(r,30));
 assert.equal(loads,1);
 await first.close();
 blocked=false;
 const reopened=await c.newPage();await reopened.goto(root+'/iroate/?later');
 for(let i=0;i<50&&!sent.length;i++)await new Promise(r=>setTimeout(r,30));
 assert.deepEqual(sent,[{p_play_id:disk.id,p_game_slug:'iroate'}]);
 await reopened.evaluate(()=>{window.dispatchEvent(new Event('online'));window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
 await new Promise(r=>setTimeout(r,250));
 assert.equal(sent.length,1);
 await reopened.close();
 blocked=true;
 const both=await c.newPage();await both.goto(root+'/iroate/?deny');
 await both.waitForFunction(()=>window.startTheFixture);
 await both.evaluate(()=>startTheFixture());
 const readBackup=p=>p.evaluate(async()=>{
   const name='iroate-pre-client-start-v1';
   if (!(await indexedDB.databases()).some(x=>x.name===name))return [];
   return new Promise((ok,fail)=>{
     const request=indexedDB.open(name);request.onerror=()=>fail(request.error);
     request.onsuccess=()=>{const db=request.result,q=db.transaction('starts').objectStore('starts').getAll();
       q.onsuccess=()=>{db.close();ok(q.result)};q.onerror=()=>{db.close();fail(q.error);};};
   });
 });
 let rows=[];
 for(let i=0;i<50&&!rows.length;i++){rows=await readBackup(both);await new Promise(r=>setTimeout(r,25));}
 assert.equal(rows.length,1,'without localStorage or module, the game must use its own IndexedDB');
 const saved=JSON.parse(rows[0].raw);assert.equal(saved.time,at+172800000);
 assert.notEqual(saved.id,disk.id);
 assert.equal(sent.length,1);
 await both.evaluate(()=>new Promise((resolve,reject)=>{
   const open=indexedDB.open('iroate-pre-client-start-v1');
   open.onerror=()=>reject(open.error);
   open.onsuccess=()=>{
     const db=open.result,tx=db.transaction('starts','readwrite');
     tx.objectStore('starts').put({id:'00000000-0000-4000-8000-000000000001',raw:'{incomplete'},'00000000-0000-4000-8000-000000000001');
     tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(tx.error);};
   };
 }));
 await both.close();
 blocked=false;
 const last=await c.newPage();await last.goto(root+'/iroate/?deny&later');
 for(let i=0;i<70&&sent.length<2;i++)await new Promise(r=>setTimeout(r,60));
 assert.deepEqual(sent.map(x=>x.p_play_id),[disk.id,saved.id]);
 await last.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
 await new Promise(r=>setTimeout(r,200));
 assert.deepEqual(await readBackup(last),[{id:'00000000-0000-4000-8000-000000000001',raw:'{incomplete'}],
  'the unreadable record remains and cannot block an independent valid receipt');
 assert.equal(sent.length,2);
 console.log('Chromium: failed asset and denied localStorage recovered with original UUID through real IndexedDB; no external traffic.');
}finally{await client.close();}
