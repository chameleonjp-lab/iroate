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
assert.equal(createHash('sha256').update(backup).digest('hex'),'33bc11e5ea939270e989b6e961da596c5caf64ec70effa67534c1b01d56b9f9f');
const root='https://chameleonjp-lab.github.io';
const at=Date.parse('2026-12-09T14:59:59Z');
const sent=[],guestSent=[];
const guestCode=await readFile(new URL('../js/guest-plays.js',import.meta.url),'utf8');
let guestDown=true;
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
   if(u.pathname==='/fixture-guest.js')return r.fulfill({body:guestCode,contentType:'application/javascript'});
   if(u.pathname==='/fixture-rpc/start_iroate_guest_play_v1'){
     const p=r.request().postDataJSON(); guestSent.push(p);
     return guestDown ? r.fulfill({status:503,json:false}) : r.fulfill({json:true});
   }
   if(u.pathname==='/fixture-rpc/lab_record_play_start_v1'){
     sent.push(r.request().postDataJSON());return r.fulfill({json:true});
   }
   if(u.pathname==='/iroate/')return r.fulfill({contentType:'text/html',body:`<!doctype html><script type="module">
     import {createGuestPlayCounter} from '/fixture-guest.js';
     const flags=new URLSearchParams(location.search);
     Date.now=()=>${at}+(flags.has('deny')?172800000:0)+(flags.has('later')?61000:0)+(flags.has('second')?259200000:0);
     if(flags.has('deny') || flags.has('denyGuest')){
       const original=Storage.prototype.setItem;
       Storage.prototype.setItem=function(k,v){
         if((flags.has('deny') && k.startsWith('chameleonjp-lab:play-start')) || (flags.has('denyGuest') && k.startsWith('iroate.guest-start.v1.'))) throw new DOMException('denied','QuotaExceededError');
         return original.call(this,k,v);
       };
     }
     const currentPlayerName=flags.has('anonymous')?'':'Fixture';
     const guestPlays=flags.has('anonymous') ? createGuestPlayCounter({
       async send(id){const res=await fetch('/fixture-rpc/start_iroate_guest_play_v1',{
         method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({p_start_id:id})
       }); if(!res.ok)throw Error(String(res.status)); return res.json();}
     }) : {record(){throw Error('named game must not start anonymous counter')}};
     window.retryGuest=()=>guestPlays.retry();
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
 await last.close();
 blocked=true;
 const anonymous=await c.newPage();await anonymous.goto(root+'/iroate/?anonymous&second');
 await anonymous.waitForFunction(()=>window.startTheFixture);
 await anonymous.evaluate(()=>startTheFixture());
 for(let i=0;i<50&&!guestSent.length;i++)await new Promise(r=>setTimeout(r,30));
 assert.equal(guestSent.length,1);
 const guestId=guestSent[0].p_start_id;
 const receiptPair=await anonymous.evaluate(id=>[
   JSON.parse(localStorage.getItem('chameleonjp-lab:play-start:v1:'+id)),
   JSON.parse(localStorage.getItem('iroate.guest-start.v1.'+id))
 ],guestId);
 assert.equal(receiptPair[0].id,guestId);assert.equal(receiptPair[0].time,at+259200000);
 assert.equal(receiptPair[1].startId,guestId);assert.equal(sent.length,2);
 await anonymous.close();blocked=false;
 const retry=await c.newPage();await retry.goto(root+'/iroate/?anonymous&second&later');
 await retry.waitForFunction(()=>window.retryGuest);
 for(let i=0;i<75&&sent.length<3;i++)await new Promise(r=>setTimeout(r,30));
 assert.equal(guestSent.length,1,'the common path can finish while the guest receipt is still pending');
 guestDown=false;await retry.evaluate(()=>retryGuest());
 assert.equal(guestSent.length,2);assert.deepEqual(guestSent[1],guestSent[0]);
 assert.deepEqual(sent.map(x=>x.p_play_id),[disk.id,saved.id,guestId]);
 await retry.evaluate(()=>retryGuest());assert.equal(guestSent.length,2);

 await retry.close();
 blocked=true;guestDown=true;
 const inverse=await c.newPage();
 await inverse.goto(root+'/iroate/?anonymous&deny&denyGuest&second');
 await inverse.waitForFunction(()=>window.startTheFixture);
 await inverse.evaluate(()=>startTheFixture());
 for(let i=0;i<60&&guestSent.length<3;i++) await new Promise(r=>setTimeout(r,30));
 assert.equal(guestSent.length,3);
 const inverseId=guestSent[2].p_start_id;
 let inverseSaved=[];
 for(let i=0;i<60&&!inverseSaved.length;i++) {
   inverseSaved=(await readBackup(inverse)).filter(r=>r.id===inverseId);
   if(!inverseSaved.length)await new Promise(r=>setTimeout(r,30));
 }
 assert.equal(inverseSaved.length,1);
 const inverseTime=JSON.parse(inverseSaved[0].raw).time;
 assert.equal(inverseTime,at+172800000+259200000);
 assert.equal(new Date(inverseTime+9*3600000).toISOString().slice(0,10),'2026-12-14');
 assert.equal(await inverse.evaluate(k=>localStorage.getItem(k),'iroate.guest-start.v1.'+inverseId),null);
 await inverse.close();
 blocked=false;guestDown=false;
 const inverseReopen=await c.newPage();
 await inverseReopen.goto(root+'/iroate/?anonymous&deny&second&later');
 await inverseReopen.waitForFunction(()=>window.retryGuest);
 for(let i=0;i<85&&sent.length<4;i++)await new Promise(r=>setTimeout(r,40));
 await inverseReopen.evaluate(()=>retryGuest());
 assert.equal(guestSent.length,4,'dedicated receipt must retry after close');
 assert.deepEqual(guestSent[3],guestSent[2]);
 await inverseReopen.evaluate(()=>retryGuest());assert.equal(guestSent.length,4);
 await inverseReopen.close();
 const acknowledged=await c.newPage();
 await acknowledged.goto(root+'/iroate/?anonymous&second&later');
 await acknowledged.waitForFunction(()=>window.retryGuest);
 await acknowledged.evaluate(()=>retryGuest());
 assert.equal(guestSent.length,4,'accepted dedicated receipt must not reappear on a second reopen');
 assert.deepEqual(sent.filter(r=>r.p_play_id===inverseId),[{p_play_id:inverseId,p_game_slug:'iroate'}]);
 console.log('iroate inverse case: one matching UUID reached each mock receiver and original JST date retained before legacy handoff');
 const local=await client.newContext({serviceWorkers:'block'});
 let external=0;
 await local.route('**/*',r=>r.request().url()===root+'/iroate/offline-fixture'
  ? r.fulfill({body:'<!doctype html><title>Isolated recovery</title>',contentType:'text/html'})
  : (external++,r.abort()));
 const localPage=await local.newPage();await localPage.goto(root+'/iroate/offline-fixture');
 const kept=await localPage.evaluate(({code,at})=>{
  let allow=false,imports=0,next=0;
  const scheduled=new Map();
  const storage={getItem(key){if(!allow)throw Error('denied');return localStorage.getItem(key);},
   setItem(key,value){if(!allow)throw Error('denied');return localStorage.setItem(key,value);}};
  const env={indexedDB:{open(){return {};}},
   setTimeout(fn){scheduled.set(++next,fn);return next;},clearTimeout(n){scheduled.delete(n);}};
  const make=new Function('localStorage','navigator','globalThis','raise',code.replace('import(/* @vite-ignore */ url)','raise(url)')+';return recordLabStart;');
  const record=make(storage,{onLine:false},env,()=>{imports++;throw Error('offline');});
  const id='11111111-1111-4111-8111-111111111111',key='chameleonjp-lab:play-start:v1:'+id;
  record(id,at);record(id,at+3000);
  const before=localStorage.getItem(key);allow=true;
  if(scheduled.size!==1)throw Error('storage recovery timer not armed');
  for(const [n,fn] of [...scheduled]){scheduled.delete(n);fn();}
  return {key,before,saved:JSON.parse(localStorage.getItem(key)),imports};
 },{code:app,at});
 assert.equal(kept.before,null);
 assert.deepEqual(kept.saved,{id:'11111111-1111-4111-8111-111111111111',slug:'iroate',time:at});
 assert.equal(kept.imports,0);await localPage.close();
 const reopenedLocal=await local.newPage();await reopenedLocal.goto(root+'/iroate/offline-fixture');
 assert.deepEqual(await reopenedLocal.evaluate(k=>JSON.parse(localStorage.getItem(k)),kept.key),kept.saved);
 assert.equal(external,0);await local.close();
  console.log('Chromium: both existing anonymous paths recovered the same UUID; lost asset, denied localStorage, and retry were isolated.');
}finally{await client.close();}
