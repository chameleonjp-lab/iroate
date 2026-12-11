import test from 'node:test';
import assert from 'node:assert/strict';
import {createGuestPlayCounter, GUEST_PENDING_PREFIX} from '../js/guest-plays.js';
const ids=['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003'];
function storage() {
  const map=new Map();
  return {map,get length(){return map.size},key:i=>[...map.keys()][i]??null,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
}

test('guest starts carry only UUIDs, survive a lost ACK/reload and count once',async()=>{
  const saved=storage(), accepted=new Set(), statuses=[];let first=true;
  const send=async id=>{accepted.add(id);if(first){first=false;throw Error('ACK lost')}};
  const counter=createGuestPlayCounter({storage:saved,send,uuid:()=>ids[0],onStatus:(...v)=>statuses.push(v)});
  assert.equal(counter.record(),ids[0]);
  await counter.retry();
  assert.equal(accepted.size,1);
  const row=JSON.parse(saved.getItem(GUEST_PENDING_PREFIX+ids[0]));
  assert.deepEqual(row,{startId:ids[0]});
  const reloaded=createGuestPlayCounter({storage:saved,send});
  await reloaded.retry();
  assert.equal(accepted.size,1);
  assert.equal(saved.length,0);
  assert.ok(statuses.some(([,status])=>status==='pending'));
});

test('new starts during an in-flight request are drained; separate tab rows are merged',async()=>{
  const saved=storage(),calls=[];let unlock;
  const gate=new Promise(r=>{unlock=r});let n=0;
  const counter=createGuestPlayCounter({storage:saved,uuid:()=>ids[n++],send:async id=>{calls.push(id);if(id===ids[0])await gate}});
  counter.record();counter.record();
  saved.setItem(GUEST_PENDING_PREFIX+ids[2],JSON.stringify({startId:ids[2]}));
  unlock();await counter.retry();await counter.retry();
  assert.deepEqual(new Set(calls),new Set(ids));
  assert.equal(saved.length,0);
});

test('storage refusal does not block starts; permanent failures do not spin',async()=>{
  let calls=0;
  const counter=createGuestPlayCounter({storage:{getItem(){throw Error()},setItem(){throw Error()},get length(){throw Error()}},uuid:()=>ids[0],send:async()=>{calls++;throw Object.assign(Error(),{retryable:false})}});
  counter.record();await counter.retry();await counter.retry();
  assert.equal(calls,1);
});

test('unavailable secure UUID generation cannot interrupt game start',()=>{
  const counter=createGuestPlayCounter({storage:null,uuid(){throw Error('crypto unavailable')},send:async()=>{assert.fail('No request without a secure ID')}});
  assert.doesNotThrow(()=>assert.equal(counter.record(),null));
});

test('mismatched guest storage key/body UUID is preserved and never sent',async()=>{const disk=storage(),raw=JSON.stringify({startId:ids[1]});disk.setItem(GUEST_PENDING_PREFIX+ids[0],raw);let count=0;await createGuestPlayCounter({storage:disk,send:async()=>count++}).retry();assert.equal(count,0);assert.equal(disk.getItem(GUEST_PENDING_PREFIX+ids[0]),raw)});

test('guest UUID collision preserves existing failure or malformed raw and never sends a replacement',async()=>{for(const raw of [JSON.stringify({startId:ids[0],permanentFailure:true}),'broken']){const disk=storage();disk.setItem(GUEST_PENDING_PREFIX+ids[0],raw);let calls=0;const counter=createGuestPlayCounter({storage:disk,uuid:()=>ids[0],send:async()=>calls++});assert.equal(counter.record(),null);await counter.retry();assert.equal(calls,0);assert.equal(disk.getItem(GUEST_PENDING_PREFIX+ids[0]),raw)}});

test('the actual guest RPC wrapper retries unknown acknowledgements without regenerating IDs', async () => {
  const { readFile } = await import('node:fs/promises');
  const { runInNewContext } = await import('node:vm');
  const source = await readFile(new URL('../js/game.js', import.meta.url), 'utf8');
  const start = source.indexOf('async function sendGuestStart(');
  const stop = source.indexOf('\nfunction renderGuestCountStatus', start);
  assert.ok(start >= 0 && stop > start);
  for (const data of [null, { accepted:true, start_id:ids[1] },
    { accepted:false, reason:'game_not_available' }, { accepted:false, reason:'play_rate_limited' },
    { accepted:false, reason:'invalid_input' }, { accepted:false, reason:'start_id_conflict' }]) {
    const disk = storage();
    const sent = [];
    let reply = data;
    const send = runInNewContext(source.slice(start,stop) + '\nsendGuestStart;', {
      GAME_SLUG:'iroate', CLIENT_VERSION:'iroate-ranking-v1', getSupabaseClient:()=>null,
      rankingRpc:async (_client, route, args)=>{
        assert.equal(route,'start_iroate_guest_play_v1');
        sent.push(args.p_start_id);
        return {data:reply};
      },
    });
    const counter = createGuestPlayCounter({storage:disk,send,uuid:()=>ids[0]});
    assert.equal(counter.record(),ids[0]);
    await counter.retry();
    const terminal = data?.reason === 'invalid_input' || data?.reason === 'start_id_conflict';
    assert.equal(JSON.parse(disk.getItem(GUEST_PENDING_PREFIX + ids[0])).permanentFailure === true, terminal);
    reply = {accepted:true,start_id:ids[0],game_slug:'iroate',client_version:'iroate-ranking-v1',play_id:ids[2]};
    await createGuestPlayCounter({storage:disk,send}).retry();
    assert.deepEqual(sent, terminal ? [ids[0]] : [ids[0],ids[0]]);
    assert.equal(disk.length,terminal ? 1 : 0);
  }
});

test('temporary failures defer old and new starts and reopen keeps the same deadline and UUIDs', async()=>{
  let time=1000, timerNum=0, available=false, index=0;
  const saved=storage(), scheduled=new Map(), calls=[];
  const host={
    navigator:{onLine:true},
    setTimeout(fn, delay){const key=++timerNum;scheduled.set(key,{fn,at:time+delay});return key;},
    clearTimeout(key){scheduled.delete(key);}
  };
  const make=()=>createGuestPlayCounter({storage:saved,host,now:()=>time,uuid:()=>ids[index++],send:async id=>{
    calls.push(id);
    if(!available)throw Error('503');
  }});
  const first=make();
  first.record();await first.retry();
  assert.deepEqual(calls,[ids[0]]);
  assert.equal([...scheduled.values()][0]?.at,16000,'temporary failure must arm a retry');
  first.record();await first.retry();
  assert.deepEqual(calls,[ids[0]],'a new start must not jump the backoff');
  first.dispose();
  const second=make();
  await second.retry();
  assert.deepEqual(calls,[ids[0]],'reopen before the deadline must not send');
  const [token,wake]=[...scheduled][0];
  time=wake.at;scheduled.delete(token);wake.fn();
  await second.retry();
  assert.deepEqual(calls,[ids[0],ids[0]]);
  assert.equal([...scheduled.values()][0]?.at,46000,'the second failure doubles the delay');
  available=true;
  const [token2,wake2]=[...scheduled][0];
  time=wake2.at;scheduled.delete(token2);wake2.fn();
  await second.retry();
  assert.deepEqual(calls,[ids[0],ids[0],ids[0],ids[1]]);
  assert.equal(saved.length,0);
  assert.equal(scheduled.size,0);
});

test('temporary cooldown stays quiet offline; permanent rejection leaves no automatic retry', async()=>{
  let time=1000, calls=0, timer;
  const saved=storage();
  const host={navigator:{onLine:true},setTimeout(fn,delay){timer={fn,delay};return 1;},clearTimeout(){timer=undefined;}};
  const counter=createGuestPlayCounter({host,now:()=>time,storage:saved,uuid:()=>ids[0],send:async()=>{
    calls++;
    if(calls===1)throw Error('network');
    throw Object.assign(Error('explicit conflict'),{retryable:false});
  }});
  counter.record();await counter.retry();
  const wake=timer.fn;
  timer=undefined;time+=15000;host.navigator.onLine=false;wake();await counter.retry();
  assert.equal(calls,1);
  assert.equal(timer,undefined);
  host.navigator.onLine=true;
  await counter.retry();await counter.retry();
  assert.equal(calls,2);
  assert.equal(timer,undefined);
  assert.equal(JSON.parse(saved.getItem(GUEST_PENDING_PREFIX+ids[0])).permanentFailure,true);
});

test('Retry-After is scoped to the failing guest RPC and does not affect concurrent ranking responses', async()=>{
 const {readFile}=await import('node:fs/promises'),{runInNewContext}=await import('node:vm');
 const source=await readFile(new URL('../js/game.js',import.meta.url),'utf8');
 const start=source.indexOf('const guestRetryHints'),stop=source.indexOf('const BEST_TIME_STORAGE_KEY',start);
 const time=Date.parse('2026-12-10T14:59:55Z');
 const {rpc,wrap}=runInNewContext(source.slice(start,stop)+';({rpc:rankingRpc,wrap:trackGuestRetryAfter});',{
  AbortController,setTimeout,clearTimeout,Date:{now:()=>time,parse:Date.parse}
 });
 const load=wrap(async path=>({
  status:503,headers:{get:()=>path==='start_iroate_guest_play_v1'?'Thu, 10 Dec 2026 15:10:00 GMT':'3600'}
 }));
 const client={rpc(path){return{async abortSignal(signal){await load(path,{signal});return {data:null,error:{message:path}};}}}};
 const [guest,ranking]=await Promise.allSettled([rpc(client,'start_iroate_guest_play_v1',{}),rpc(client,'get_best_score_ranking',{})]);
 assert.equal(guest.status,'rejected');assert.equal(guest.reason.retryAfterMs,605000);
 assert.equal(ranking.status,'fulfilled');assert.equal(ranking.value.error.message,'get_best_score_ranking');
});
