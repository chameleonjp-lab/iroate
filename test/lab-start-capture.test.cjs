'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {runInNewContext}=require('node:vm');
const source=readFileSync(join(__dirname,'../js/lab-start-capture.js'),'utf8');
const game=readFileSync(join(__dirname,'../js/game.js'),'utf8');
const code=source.slice(source.indexOf('  let playCounter;'),source.indexOf('  return {record:recordLabStart};'))
 .replace('import(/* @vite-ignore */ url)','loadFixture(url)');
const hook=game.slice(game.indexOf('function startGameAfterCountdown()'),game.indexOf('function flashWrong()'));
const start=Date.parse('2026-12-09T14:59:59Z');
const id='11111111-1111-4111-8111-111111111111';
const same='chameleonjp-lab:play-start:v1:'+id;
const tick=()=>new Promise(r=>setImmediate(r));
function harness({storage,loadFixture,origin='https://chameleonjp-lab.github.io',online=true,playerName='',guestId='unchanged-guest',io={}}){
 const listen=new Map(),ctx={Date:{now:()=>start},location:{origin},navigator:{onLine:online},
  window:{addEventListener:(k,f)=>listen.set(k,f)},document:{addEventListener(){},visibilityState:'visible'},
  crypto:{randomUUID:()=>id},localStorage:storage,loadFixture,performance:{now:()=>10},
  createGameQuestions:()=>[], renderQuestion(){}, showScreen(){}, soundEffects:{play(){}},
  updateTimer(){}, requestAnimationFrame:()=>1,currentPlayerName:playerName,guestPlays:{record:()=>{ctx.guestCalls++;return guestId;}},guestCalls:0,...io};
 runInNewContext(code+'\nconst labStartCapture={record:recordLabStart};\n'+hook+'\nthis.begin=startGameAfterCountdown;',ctx);
 return {ctx,listen};
}
function memory(){
 const rows=new Map();
 return {rows,get length(){return rows.size;},key:i=>[...rows.keys()][i]??null,
  getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v)};
}
function supported(write){
 Object.defineProperty(write,'batchOnlyProtocol',{value:1});
 return {recordPlayStart:write};
}
test('a first failed module import never loses the asynchronously relayed start',async()=>{
 const disk=memory(),calls=[];let failed=true;
 const h=harness({storage:disk,loadFixture:async()=>{
  if(failed){failed=false;throw Error('offline asset');}
  return supported((slug,{id,startedAt,legacyOwned})=>{calls.push([slug,id,startedAt,legacyOwned]);return true;});
 }});
 h.ctx.begin(7);
 assert.deepEqual(JSON.parse(disk.getItem(same)),{id,slug:'iroate',time:start});
 await tick();
 assert.equal(calls.length,0);
 h.listen.get('pageshow')({persisted:true});
 await tick();
 assert.deepEqual(calls,[['iroate',id,start,true]]);
 assert.equal(h.ctx.guestCalls,1);
});
test('a cold reopen loads the old shared journal even without a new play',async()=>{
 const disk=memory();
 const writer=harness({storage:disk,online:false,loadFixture:async()=>assert.fail('offline')});
 writer.ctx.begin(7);
 assert.deepEqual(JSON.parse(disk.getItem(same)),{id,slug:'iroate',time:start});
 const reads=[];
 harness({storage:disk,loadFixture:async()=>{reads.push(JSON.parse(disk.getItem(same)));return supported(()=>assert.fail('no new start'))}});
 await tick();
 assert.deepEqual(reads,[{id,slug:'iroate',time:start}]);
});
test('an old API cannot mint a different duplicate ID; named play does not use guest writer',async()=>{
 const disk=memory();let oldCalls=0;
 const h=harness({storage:disk,playerName:'Fixture',loadFixture:async()=>({recordPlayStart:()=>{oldCalls++;}})});
 h.ctx.begin(7);await tick();
 assert.equal(oldCalls,0);
 assert.equal(h.ctx.guestCalls,0);
 assert.deepEqual(JSON.parse(disk.getItem(same)),{id,slug:'iroate',time:start});
});
test('when localStorage fails, pass the exact same receipt to the durable module handoff',async()=>{
 const disk=memory();disk.setItem=()=>{throw Error('denied');};
 const calls=[];
 const client=supported(()=>assert.fail('must use durable handoff'));
 Object.defineProperty(client.recordPlayStart,'durable',{value:async(slug,{id,startedAt,legacyOwned})=>{
  calls.push([slug,id,startedAt,legacyOwned]);return true;
 }});
 const h=harness({storage:disk,loadFixture:async()=>client});
 h.ctx.begin(7);await tick();
 assert.deepEqual(calls,[['iroate',id,start,true]]);
});

test('a stale tab does not recreate a start already transferred by another tab',async()=>{
 const disk=memory();
 let release, entered, called=0;
 const ready=new Promise(r=>entered=r), hold=new Promise(r=>release=r);
 const h=harness({storage:disk,loadFixture:async()=>{entered();await hold;return supported(()=>{called++;return true;});}});
 h.ctx.begin(7);
 await ready;
 assert.ok(disk.getItem(same));
 disk.rows.delete(same);
 release();await tick();
 assert.equal(called,0);
 assert.equal(disk.getItem(same),null);
});
test('an altered local receipt never overwrites a different time in the same key',async()=>{
 const disk=memory(), calls=[];
 let release, entered;
 const ready=new Promise(r=>entered=r),hold=new Promise(r=>release=r);
 const h=harness({storage:disk,loadFixture:async()=>{entered();await hold;return supported((...args)=>calls.push(args));}});
 h.ctx.begin(7);
 await ready;
 const alternate=JSON.stringify({id,slug:'iroate',time:start+1});
 disk.setItem(same,alternate);
 release();await tick();
 assert.deepEqual(calls,[]);
 assert.equal(disk.getItem(same),alternate);
});

test('one anonymous start carries the same UUID into both existing receipt paths',async()=>{
 const guestId='22222222-2222-4222-8222-222222222222';
 const disk=memory(),seen=[];
 const h=harness({storage:disk,guestId,loadFixture:async()=>supported((slug,row)=>{seen.push([slug,row.id]);return true;})});
 h.ctx.begin(7); await tick();
 assert.equal(h.ctx.guestStartId,guestId);
 assert.equal(h.ctx.guestCalls,1);
 assert.equal(disk.getItem(same),null);
 assert.deepEqual(JSON.parse(disk.getItem('chameleonjp-lab:play-start:v1:'+guestId)),{id:guestId,slug:'iroate',time:start});
 assert.deepEqual(seen,[['iroate',guestId]]);
});
test('a named game still uses the existing common receipt path only',async()=>{
 const disk=memory(),seen=[];
 const h=harness({storage:disk,playerName:'Fixture',loadFixture:async()=>supported((slug,row)=>{seen.push([slug,row.id]);return true;})});
 h.ctx.guestStartId='22222222-2222-4222-8222-222222222222';
 h.ctx.begin(7); await tick();
 assert.equal(h.ctx.guestCalls,0);
 assert.deepEqual(seen,[['iroate',id]]);
});

for(const scenario of ['timer','pagehide','backup pending','duplicate start'])test('preserves same original guest receipt offline: '+scenario,()=>{
 let ready=false,seq=0,loads=0;
 const disk=memory(),timers=new Map();
 const storage={
  getItem(k){if(!ready)throw Error('offline storage');return disk.getItem(k);},
  setItem(k,v){if(!ready)throw Error('offline storage');disk.setItem(k,v);}
 };
 const h=harness({storage,online:false,guestId:id,loadFixture:async()=>{loads++;throw Error('offline');},io:{
  indexedDB:scenario==='backup pending'?{open:()=>({})}:undefined,
  setTimeout(fn){timers.set(++seq,fn);return seq;},clearTimeout:n=>timers.delete(n)
 }});
 h.ctx.recordLabStart(id,start);
 if(scenario==='duplicate start')h.ctx.recordLabStart(id,start+1000);
 assert.equal(disk.rows.size,0);
 ready=true;
 if(scenario==='pagehide')h.listen.get('pagehide')();
 else for(const [n,fn] of [...timers]){timers.delete(n);fn();}
 assert.deepEqual(JSON.parse(disk.getItem(same)),{id,slug:'iroate',time:start});
 assert.equal(timers.size,0);assert.equal(loads,0);
});
