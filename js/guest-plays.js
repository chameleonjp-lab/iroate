// Count-only queue inspired by Takkeu. Never stores names or scores.
export const GUEST_PENDING_PREFIX = 'iroate.guest-start.v1.';
const validUuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
function defaultStorage() {try {return globalThis.localStorage;} catch {return null;}}

const backupName = 'iroate-guest-start-backup-v1';

// Scope fallback to anonymous starts. The common receipt and ranking have their own stores.
async function backupAccess(mode, action, create = false) {
  let db;
  try {
    const idb = globalThis.indexedDB;
    if (!idb) return;
    if (!create && typeof idb.databases === 'function'
        && !(await idb.databases()).some(entry => entry.name === backupName)) return;
    db = await new Promise((resolve, reject) => {
      const request = idb.open(backupName, 1);
      let blocked = false;
      request.onblocked = () => { blocked = true; reject(new Error('Guest backup database is blocked')); };
      request.onupgradeneeded = () => {
        if (!create) request.transaction.abort();
        else request.result.createObjectStore('pending', {keyPath:'startId'});
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => { if (blocked) request.result.close(); else resolve(request.result); };
    });
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('pending', mode);
      const request = action(transaction.objectStore('pending'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
  } catch {
    // If both stores are unavailable the in-memory copy remains retryable in this tab.
  } finally { db?.close(); }
}

export function createGuestPlayCounter({storage=defaultStorage(),send,uuid=()=>crypto.randomUUID(),onStatus=()=>{}}) {
  function read() {
    try {
      return Array.from({length:storage?.length??0},(_,i)=>storage.key(i))
        .filter(key=>key?.startsWith(GUEST_PENDING_PREFIX)).map(key=>{
          try {const row=JSON.parse(storage.getItem(key));return key===GUEST_PENDING_PREFIX+row?.startId?row:null;} catch {return null;}
        }).filter(row=>row && validUuid(row.startId) && (row.permanentFailure===undefined || typeof row.permanentFailure==='boolean'));
    } catch {return [];}
  }
  let pending=read(),inFlight=null,followUp=false;
  let writes=Promise.resolve();
  function persist(row, terminal=false) {
    const key=GUEST_PENDING_PREFIX+row.startId, saved={...row}, json=JSON.stringify(saved);
    let local=false;
    try {storage?.setItem(key,json);local=storage?.getItem(key)===json;}catch{/* Try IndexedDB. */}
    if (!local || terminal) writes=writes.then(()=>backupAccess('readwrite',store=>store.put(saved),!local));
  }
  function forget(id) {try {storage?.removeItem(GUEST_PENDING_PREFIX+id);}catch{/* A lost ACK is deduplicated server-side. */}}
  function retry() {
    if(inFlight)return inFlight;
    for(const row of read()) if(!pending.some(p=>p.startId===row.startId))pending.push(row);
    inFlight=(async()=>{
      await writes;
      const recovered=await backupAccess('readonly',store=>store.getAll()) ?? [];
      for(const row of recovered) {
        if(!validUuid(row?.startId) || ![undefined,true,false].includes(row.permanentFailure))continue;
        const existing=pending.find(item=>item.startId===row.startId);
        if(!existing)pending.push(row);
        else if(row.permanentFailure===true)existing.permanentFailure=true;
      }
      for(;;) {
        const row=pending.find(p=>!p.permanentFailure);
        if(!row)return;
        try {
          onStatus(row.startId,'counting');
          await send(row.startId);
          pending=pending.filter(p=>p.startId!==row.startId);forget(row.startId);
          await backupAccess('readwrite',store=>store.delete(row.startId));
          onStatus(row.startId,'counted');
        } catch(error) {
          onStatus(row.startId,'pending');
          if(error?.retryable !== false)return;
          row.permanentFailure=true;persist(row,true);await writes;
          onStatus(row.startId,'failed');
        }
      }
    })().finally(()=>{
      inFlight=null;
      if(followUp){followUp=false;return retry();}
    });
    return inFlight;
  }
  return {
    record() {
      let startId;
      try {startId=uuid();} catch {return null;}
      if(!validUuid(startId))return null;
      if(pending.some(row=>row.startId===startId))return null;
      try {if(storage?.getItem(GUEST_PENDING_PREFIX+startId)!=null)return null;}catch{/* Unavailable storage still allows an in-memory anonymous start. */}
      const row={startId};pending.push(row);persist(row);
      onStatus(startId,'pending');
      if(inFlight)followUp=true;
      void retry();
      return startId;
    },
    retry
  };
}
