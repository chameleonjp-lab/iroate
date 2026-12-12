// Capture locally before the remote Lab module loads. Guest and named
// ranking writers are intentionally independent of this old shared receipt.
export function createLabStartCapture() {
  let playCounter;
  let playCounterAttempts = 0;
  let replayLabStarts;
  const waitForLabStarts = new Map();
  const labStartPrefix = "chameleonjp-lab:play-start:v1:";
  const labOfficialOrigins = ["https://chameleonjp-lab.github.io", "https://chameleonjp.com"];
  const labBackupDb = "iroate-pre-client-start-v1";
  const labIdValid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  let scanningLabBackup;
  const askLabBackup = request => new Promise((resolve,reject) => {
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  async function withLabBackup(create, mode, action) {
    const api=globalThis.indexedDB;
    if (!api) return null;
    if (!create && typeof api.databases === "function" &&
        !(await api.databases()).some(info=>info.name===labBackupDb)) return null;
    const request=api.open(labBackupDb,1);
    request.onupgradeneeded=()=>{
      if (create) request.result.createObjectStore("starts");
      else request.transaction.abort();
    };
    const db=await askLabBackup(request);
    try {
      const transaction=db.transaction("starts",mode);
      const done=new Promise((resolve,reject)=>{
        transaction.oncomplete=resolve;
        transaction.onabort=()=>reject(transaction.error??new Error("start backup aborted"));
      });
      const value=Promise.resolve().then(()=>action(transaction.objectStore("starts"))).catch(error=>{
        try { transaction.abort(); } catch (_) {}
        throw error;
      });
      return (await Promise.all([value,done]))[0];
    } finally { db.close(); }
  }
  function restoreLabBackup() {
    if (scanningLabBackup) return scanningLabBackup;
    scanningLabBackup=withLabBackup(false,"readonly",store=>askLabBackup(store.getAll())).then(rows=>{
      for (const item of rows??[]) {
        if (!item || typeof item.id!=="string" || !labIdValid.test(item.id) ||
            typeof item.raw!=="string" || waitForLabStarts.has(item.id)) continue;
        let row;
        try { row=JSON.parse(item.raw); } catch (_) { continue; }
        if (row?.id!==item.id || row.slug!=="iroate" || !Number.isSafeInteger(row.time) || row.time<0) continue;
        waitForLabStarts.set(item.id,{time:row.time,saved:false,raw:item.raw,backup:Promise.resolve(true)});
      }
    }).catch(()=>{}).finally(()=>{scanningLabBackup=undefined;});
    return scanningLabBackup;
  }
  function loadPlayCounter() {
    if (playCounter) return playCounter;
    const attempt = playCounterAttempts;
    const url = (globalThis.location?.origin === "https://chameleonjp.com" ? "https://chameleonjp.com/chameleonjp_lab/play-start.js" : "https://chameleonjp-lab.github.io/chameleonjp_lab/play-start.js")
      + (attempt ? "?iroate-reopen=" + attempt : "");
    return playCounter = import(/* @vite-ignore */ url).catch((error) => {
      playCounter = undefined;
      playCounterAttempts = Math.min(attempt + 1, 3);
      throw error;
    });
  }
  function flushCapturedLabStarts() {
    if (!waitForLabStarts.size || navigator.onLine === false || replayLabStarts) return replayLabStarts;
    replayLabStarts = Promise.resolve().then(async () => {
      const {recordPlayStart:receiver} = await loadPlayCounter();
      // An older receiver may ignore the supplied UUID. Its own startup may
      // still recover the legacy journal, but never call it with a second ID.
      if (receiver?.batchOnlyProtocol !== 1) {
        playCounter = undefined;
        playCounterAttempts = Math.min(playCounterAttempts + 1, 3);
        return;
      }
      for (const [id, row] of waitForLabStarts) {
        const backedUp=await row.backup;
        if (backedUp === "conflict") continue;
        try {
          if (row.saved) {
            const stored=localStorage.getItem(labStartPrefix + id);
            if (stored === null) {
              waitForLabStarts.delete(id);
              continue; // Another tab already took ownership or cleared its copy.
            }
            if (stored !== row.raw) continue; // Do not overwrite a different saved receipt.
          }
        } catch (_) { /* If unavailable, pass the same ID, never a new one. */ }
        try {
          const args = {id, startedAt:row.time, legacyOwned:true};
          const ok = !row.saved && typeof receiver.durable === "function"
            ? await receiver.durable("iroate", args)
            : receiver("iroate", args);
          if (ok === true) {
            if (backedUp) await withLabBackup(false,"readwrite",async store=>{
              const current=await askLabBackup(store.get(id));
              if (current?.raw===row.raw) await askLabBackup(store.delete(id));
            });
            waitForLabStarts.delete(id);
          }
        } catch (_) { /* Keep this receipt without blocking other starts. */ }
      }
    }).catch(() => {}).finally(() => { replayLabStarts = undefined; });
    return replayLabStarts;
  }
  function recordLabStart(guestStartId, time = Date.now()) {
    if (!labOfficialOrigins.includes(location.origin)) return;
    // Retain the old routes; only reconcile the identity of a new guest start.
    const id = labIdValid.test(guestStartId ?? "") ? guestStartId : globalThis.crypto?.randomUUID?.();
    if (!labIdValid.test(id??"") ||
        !Number.isSafeInteger(time) || time < 0) return;
    const row = {id, slug:"iroate", time};
    const key = labStartPrefix + id, raw = JSON.stringify(row);
    let saved = false;
    try {
      if (localStorage.getItem(key) !== null) return;
      localStorage.setItem(key, raw);
      saved = localStorage.getItem(key) === raw;
    } catch (_) { /* Durable module handoff can still work if localStorage is denied. */ }
    const backup=saved?undefined:withLabBackup(true,"readwrite",async store=>{
      const prior=await askLabBackup(store.get(id));
      if (prior) return prior.raw===raw ? true : "conflict";
      await askLabBackup(store.add({id,raw},id));
      return true;
    }).catch(()=>false);
    waitForLabStarts.set(id, {time,saved,raw,backup});
    void flushCapturedLabStarts();
    // A new start is also a retry opportunity for a previous backup scan.
    void restoreLabBackup().then(()=>flushCapturedLabStarts());
  }
  async function restorePendingPlayStarts() {
    if (!labOfficialOrigins.includes(location.origin)) return;
    await restoreLabBackup();
    if (navigator.onLine === false) return;
    if (waitForLabStarts.size) return flushCapturedLabStarts();
    if (playCounter) return;
    try {
      const hasPending = localStorage.getItem("chameleonjp-lab:play-start-batch-used:v2") === "1"
        || Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).some((key) =>
          key?.startsWith("chameleonjp-lab:play-start:v1:")
          || key?.startsWith("chameleonjp-lab:play-start-retained:v2:")
          || key?.startsWith("chameleonjp-lab:play-start-batch-ingress:v2:"));
      if (hasPending) void loadPlayCounter().catch(() => {});
    } catch (_) { /* Local storage may be unavailable. Starting a game still works. */ }
  }
  restorePendingPlayStarts();
  window.addEventListener("online", restorePendingPlayStarts);
  window.addEventListener("pageshow", event => { if (event.persisted) void restorePendingPlayStarts(); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") restorePendingPlayStarts();
  });

  return {record:recordLabStart};
}
