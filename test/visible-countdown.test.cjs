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
