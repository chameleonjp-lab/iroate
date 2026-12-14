const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../js/game.js'),'utf8');
function trial(name='') {
  const slice=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert.ok(i>=0&&j>i);return source.slice(i,j)};
  const handlers={},starts=[],guests=[],timers=new Map();
  let seq=0,time=10;
  const event={addEventListener(k,f){(handlers[k]??=[]).push(f)}};
  const ctx={document:{...event,hidden:false},window:{...event,setTimeout(f){timers.set(++seq,f);return seq}},
    clearTimeout:id=>timers.delete(id),currentPlayerName:name,roundId:1,countdownTimeoutId:null,
    performance:{now:()=>time},Date:{now:()=>time},countdownNumber:{},showScreen:s=>ctx.currentScreen=s,
    createGameQuestions:()=>[{}],renderQuestion(){},soundEffects:{play(){},handleVisibility(){}},
    requestAnimationFrame:()=>1,updateTimer(){},guestPlays:{record(){guests.push(time);return 'guest'}},
    createLabStartCapture:()=>({record:(id,t)=>starts.push([id,t])})};
  vm.runInNewContext([source.match(/function clearCountdown\(\)[\s\S]*?\n}/)[0],slice(source.includes('let waitingRound')?'let waitingRound':'function startCountdown()', 'function flashWrong()'),
    slice("document.addEventListener('visibilitychange'", "document.addEventListener('click'")].join('\n'),ctx);
  ctx.startCountdown();
  return {ctx,starts,guests,fire:k=>handlers[k].forEach(f=>f()),time:t=>time=t,
    tick(){assert.equal(timers.size,1);const [[id,f]]=timers;timers.delete(id);f();return f;}};
}
for(const name of ['', 'Alice'])test('final tick waits for a visible first question: '+(name||'guest'),()=>{
  const x=trial(name);x.tick();x.tick();x.ctx.document.hidden=true;x.tick();
  assert.equal(x.ctx.currentScreen,'countdown');assert.deepEqual(x.starts,[]);assert.deepEqual(x.guests,[]);
  x.fire('pagehide');x.ctx.document.hidden=false;x.fire('visibilitychange');assert.deepEqual(x.starts,[]);
  x.time(5200);x.fire('pageshow');x.fire('visibilitychange');x.fire('pageshow');
  assert.equal(x.ctx.currentScreen,'game');assert.equal(x.ctx.startTime,5200);
  assert.deepEqual(x.starts,[[name?undefined:'guest',5200]]);assert.deepEqual(x.guests,name?[]:[5200]);
});
test('cancelled callbacks cannot advance a replacement; visibility never skips 2 or 1',()=>{
  const x=trial();const old=x.tick();x.ctx.clearCountdown();x.ctx.roundId++;x.ctx.startCountdown();
  old();x.fire('visibilitychange');assert.equal(x.ctx.countdownNumber.textContent,'3');
  x.tick();x.fire('pageshow');assert.equal(x.ctx.countdownNumber.textContent,'2');
  x.tick();assert.equal(x.ctx.countdownNumber.textContent,'1');assert.deepEqual(x.starts,[]);
  const final=x.tick();final();assert.deepEqual(x.starts,[['guest',10]]);
});
test('abandoned invisible countdown never wakes up',()=>{
  const x=trial();x.tick();x.tick();x.ctx.document.hidden=true;x.tick();x.ctx.clearCountdown();
  x.ctx.currentScreen='title';x.ctx.document.hidden=false;x.fire('visibilitychange');x.fire('pageshow');
  assert.deepEqual(x.starts,[]);assert.equal(x.ctx.currentScreen,'title');
});

async function guestResult(offline,{collision=false,denied=false}={}) {
  const {createGuestPlayCounter}=await import('../js/guest-plays.js');
  const born=Date.parse('2026-12-12T14:59:59.000Z'),starts=[],sends=[],writes=[],during=[];
  const id='10000000-0000-4000-8000-000000000001';
  const prior='10000000-0000-4000-8000-000000000002';
  const prefix='iroate.guest-start.v1.', data=new Map();
  let now=born;
  if(!offline)data.set(prefix+prior,JSON.stringify({startId:prior,retryAt:born+60000}));
  const storage={get length(){return data.size},key:i=>[...data.keys()][i],
    getItem:k=>data.get(k)??null,setItem(k,v){if(denied)throw Error("quota");data.set(k,v)},removeItem:k=>data.delete(k)};
  const noop=()=>{},status={},host={navigator:{onLine:!offline},addEventListener:noop,setTimeout:()=>1,clearTimeout:noop};
  const c={currentPlayerName:'',window:host,document:{getElementById:()=>({})},
    setTranslatedText:(el,value)=>el.textContent=value,guestCountStatusText:status,rankingStatus:{},
    performance:{now:()=>now},Date:{now:()=>now},roundId:1,getLanguage:()=> 'ja',
    renderColorButtons:noop,stopTimer:noop,clearCountdown:noop,hideToast:noop,setResultActionsDisabled:noop,
    resetRankingUi:()=>status.hidden=true,timer:{},questionCount:{},instructionText:{},displayWord:{removeAttribute:noop},
    startCountdown:noop,createGameQuestions:()=>[{}],renderQuestion:noop,showScreen:s=>c.currentScreen=s,
    soundEffects:{play:noop},requestAnimationFrame:()=>1,updateTimer:noop,
    labStartCapture:{record:(key,at)=>starts.push([key,at])},loadRankings:noop,scoreQueue:{enqueue:r=>writes.push(r)},
    createGuestPlayCounter:options=>createGuestPlayCounter({...options,storage,now:()=>now,uuid:()=>collision?prior:id}),
    GAME_SLUG:'iroate',CLIENT_VERSION:'fixture',getSupabaseClient:noop,
    rankingRpc:async(_,name,params)=>{
      assert.equal(name,'start_iroate_guest_play_v1');
      sends.push(params.p_start_id);during.push(status.textContent);
      return {data:{accepted:true,start_id:params.p_start_id,game_slug:'iroate',client_version:'fixture',
        play_id:'10000000-0000-4000-8000-000000000003'}};
    }};
  const part=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)+1));
  vm.runInNewContext([
    part('function renderGuestCountStatus()', 'function renderRankingSummary('),
    part('function startGame()', 'let waitingRound'),
    part('function startGameAfterCountdown()', 'function flashWrong()'),
    part('function onScoreQueueChange(', 'function renderGuestCountStatus()'),
    'this.retry=guestPlays.retry'
  ].join('\n'),c);
  c.startGame();c.startGameAfterCountdown();
  c.currentScreen='result';await c.syncScoreAndRankings(null);await c.retry();
  return {c,id,prior,starts,sends,writes,during,status,pending:()=>data.has(prefix+id),
    retry:async dt=>{now=born+dt;host.navigator.onLine=true;await c.retry()}};
}
for(const offline of [true,false])test('a guest waiting for '+(offline?'network':'another start cooldown')+' is pending, not in flight',async()=>{
  const x=await guestResult(offline);
  assert.equal(x.status.textContent,'プレイ回数は通信回復後に再送します。');
  assert.equal(x.pending(),true);assert.deepEqual(x.sends,[]);
  if(!offline){await x.retry(59999);assert.deepEqual(x.sends,[])}
  await x.retry(60000);
  assert.deepEqual(x.sends,offline?[x.id]:[x.prior,x.id]);
  if(!offline)assert.equal(x.during[0],'プレイ回数は通信回復後に再送します。');
  assert.equal(x.during.at(-1),'プレイ回数を記録中です…');
  assert.equal(x.status.textContent,'プレイ回数を記録しました。');
  assert.equal(x.pending(),false);assert.deepEqual(x.writes,[]);
  assert.deepEqual(x.starts,[[x.id,Date.parse('2026-12-12T14:59:59.000Z')]]);
});
test('no guest ID still shows failure, not a queued play',async()=>{
  const x=await guestResult(false,{collision:true});
  assert.equal(x.status.textContent,'プレイ回数を記録できませんでした。');
  assert.deepEqual(x.writes,[]);assert.deepEqual(x.sends,[]);
});

test('blocked local storage: in-tab recovery only, no score or new start',async()=>{
  const x=await guestResult(true,{denied:true});
  assert.equal(x.pending(),false);
  assert.equal(x.status.textContent,'プレイ回数は通信回復後に再送します。');
  await x.retry(60000);
  assert.deepEqual(x.sends,[x.id]);assert.equal(x.status.textContent,'プレイ回数を記録しました。');
  assert.equal(x.starts.length,1);assert.deepEqual(x.writes,[]);
});
test('old guest and same-name score events do not repaint a later named result',async()=>{
  const x=await guestResult(true), c=x.c;
  c.currentPlayerName='Alice';c.scorePlay={id:'new',name:'Alice'};c.roundId++;
  c.startGame();c.startGameAfterCountdown();c.currentScreen='result';
  await c.syncScoreAndRankings(null);
  c.rankingStatus.textContent='current';
  c.onScoreQueueChange({id:'old',state:'submitted',payload:{p_display_name:'Alice'}},{});
  await x.retry(60000);
  assert.deepEqual(x.sends,[x.id]);assert.equal(x.status.hidden,true);
  assert.equal(c.rankingStatus.textContent,'current');assert.deepEqual(x.writes,[]);
  assert.deepEqual(x.starts.map(([id])=>id),[x.id,undefined]);
});
