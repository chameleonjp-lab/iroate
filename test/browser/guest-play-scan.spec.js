import {test} from '@playwright/test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const origin='http://iroate-fixture.localhost';
const initial=Date.parse('2026-12-11T14:59:59Z');
const a='10000000-0000-4000-8000-000000000015';
const b='10000000-0000-4000-8000-000000000016';
const name='iroate-guest-start-backup-v1';

test('temporary backup denial cannot bypass a persisted Retry-After',async({browser})=>{
  const context=await browser.newContext({serviceWorkers:'block'});
  const body=await readFile(new URL('../../js/guest-plays.js',import.meta.url),'utf8');
  const unexpected=[];
  await context.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin===origin&&u.pathname==='/guest-plays.js')return r.fulfill({contentType:'text/javascript',body});
   if(u.origin===origin&&u.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html>'});
   if(u.origin===origin&&u.pathname==='/favicon.ico')return r.fulfill({status:204});
   unexpected.push(u.href);return r.abort();
  });
  const seed=await context.newPage();
  await seed.goto(origin);
  await seed.evaluate(async({a,b,name,initial})=>{
   const req=indexedDB.open(name,1);
   req.onupgradeneeded=()=>req.result.createObjectStore('pending',{keyPath:'startId'});
   const db=await new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
   await new Promise((resolve,reject)=>{
    const tx=db.transaction('pending','readwrite');
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    tx.objectStore('pending').put({startId:a,retryAt:initial+600000,retryDelay:15000});
   });
   db.close();
   localStorage.setItem('iroate.guest-start.v1.'+b,JSON.stringify({startId:b}));
  },{a,b,name,initial});
  await seed.close();
  const receiver=await context.newPage();
  await receiver.goto(origin);
  const cold=await receiver.evaluate(async initial=>{
   const {createGuestPlayCounter}=await import('/guest-plays.js');
   const native=window.indexedDB;
   // Some storage policies deny enumeration but allow opening a known store.
   Object.defineProperty(native,'databases',{configurable:true,value:async()=>{throw new DOMException('fixture blocks enumeration','SecurityError');}});
   window.blockRead=true;
   Object.defineProperty(window,'indexedDB',{configurable:true,get(){
    if(window.blockRead)throw new DOMException('fixture read denial','SecurityError');
    return native;
   }});
   window.sent=[];window.clock=initial+2000;window.timers=[];
   const host={navigator:{onLine:true},setTimeout(fn,ms){window.scheduled=fn;timers.push(ms);return timers.length;},clearTimeout(){}};
   window.counter=createGuestPlayCounter({host,send:async id=>sent.push(id),now:()=>clock});
   await window.counter.retry();
   return {sent,timers};
  },initial);
  assert.deepEqual(cold,{sent:[],timers:[15000]},'unreadable IndexedDB may hold a later server deadline; no local record can overtake it');
  await receiver.evaluate(async()=>{
   window.clock+=14999;
   await counter.retry();
   window.clock++;
   window.blockRead=false;
   window.scheduled();
   await counter.retry();
  });
  assert.deepEqual(await receiver.evaluate(()=>({sent,timers})),{sent:[],timers:[15000,583000]});
  await receiver.evaluate(async initial=>{
   window.clock=initial+599999;
   await counter.retry();
   window.clock++;
   window.scheduled();
   await counter.retry();
  },initial);
  assert.deepEqual((await receiver.evaluate(()=>sent)).sort(),[a,b]);
  await receiver.evaluate(()=>counter.dispose());
  await receiver.reload();
  assert.deepEqual(await receiver.evaluate(async()=>{
   const {createGuestPlayCounter}=await import('/guest-plays.js');
   const sent=[];await createGuestPlayCounter({send:async id=>sent.push(id)}).retry();return sent;
  }),[]);
  assert.deepEqual(unexpected,[]);
  await context.close();
});

test('checking without a previous game does not create an empty database',async({browser})=>{
  const ctx=await browser.newContext({serviceWorkers:'block'});
  const body=await readFile(new URL('../../js/guest-plays.js',import.meta.url),'utf8');
  await ctx.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin===origin&&u.pathname==='/guest-plays.js')return r.fulfill({contentType:'text/javascript',body});
    if(u.origin===origin&&u.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html>'});
    return r.abort();
  });
  const page=await ctx.newPage();
  await page.goto(origin);
  assert.deepEqual(await page.evaluate(async(name)=>{
    const {createGuestPlayCounter}=await import('/guest-plays.js');
    const sent=[],timers=[];
    await createGuestPlayCounter({host:{setTimeout(_fn,ms){timers.push(ms);return 1;}},send:async id=>sent.push(id)}).retry();
    const created=typeof indexedDB.databases==='function'?(await indexedDB.databases()).some(db=>db.name===name):await new Promise((resolve,reject)=>{
      const req=indexedDB.open(name,1);
      let absent=false;
      req.onupgradeneeded=()=>{absent=true;req.transaction.abort();};
      req.onerror=()=>absent?resolve(false):reject(req.error);
      req.onsuccess=()=>{req.result.close();resolve(true);};
    });
    return {sent,timers,created};
  },name),{sent:[],timers:[],created:false});
  await ctx.close();
});
