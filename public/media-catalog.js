'use strict';
(function(root){
 function browserStore(){
  if(typeof indexedDB==='undefined')return null;let dbPromise;
  const db=()=>dbPromise ||= new Promise((resolve,reject)=>{const r=indexedDB.open('blomp-pocket-media-catalog',1);r.onupgradeneeded=()=>r.result.createObjectStore('accounts');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Media cache unavailable'))});
  async function read(key){const d=await db();return new Promise((resolve,reject)=>{const r=d.transaction('accounts','readonly').objectStore('accounts').get(key);r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error)})}
  async function write(key,value){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('accounts','readwrite');t.objectStore('accounts').put(value,key);t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error)})}
  async function remove(key){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('accounts','readwrite');t.objectStore('accounts').delete(key);t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error)})}
  return {read,write,remove};
 }
 function create({owner,listPage,progress=()=>{},ttl=300000,keep=()=>true,store=browserStore()}){
  let cache=null,task=null,controller=null,revision=0;const blocked=new Map();
  const account=()=>String(owner()||'').trim().toLowerCase();
  function reset({discardStored=false}={}){const who=account();revision++;cache=null;if(controller)controller.abort();controller=null;task=null;if(discardStored&&who&&store){const token={};blocked.set(who,token);Promise.resolve().then(()=>store.remove(who)).catch(()=>{}).finally(()=>{if(blocked.get(who)===token)blocked.delete(who)})}}
  async function getCached(){const who=account();if(!who)return null;if(cache?.account===who)return cache.items.slice();if(!store||blocked.has(who))return null;const current=revision;let value,timer;try{value=await Promise.race([store.read(who),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),500)})])}catch{return null}finally{clearTimeout(timer)}if(current!==revision||account()!==who||blocked.has(who))return null;if(cache?.account===who)return cache.items.slice();if(!value||!Array.isArray(value.items)||!Number.isFinite(value.time))return null;cache={account:who,items:value.items.filter(x=>x&&typeof x.name==='string'&&keep(x)),time:value.time};return cache.items.slice()}
  function get(){
   const who=account();if(!who)return Promise.reject(Error('Sign in to load media.'));
   if(cache&&cache.account===who&&Date.now()-cache.time<ttl)return Promise.resolve(cache.items.slice());
   if(task&&task.account===who)return task.promise;
   if(task||cache?.account&&cache.account!==who)reset();
   const current=++revision,abort=new AbortController();controller=abort;
   const promise=(async()=>{let marker='',all=[],checked=0;for(;;){const page=await listPage(marker,abort.signal);if(abort.signal.aborted||current!==revision||account()!==who)throw new DOMException('Media loading stopped','AbortError');if(!Array.isArray(page))throw Error('Could not read the storage file list.');checked+=page.length;all.push(...page.filter(x=>x.name&&!x.name.endsWith('/')&&!['.blomp-pocket-segments/','.blomp-pocket-data/'].some(p=>x.name.startsWith(p))&&keep(x)));progress(checked,all);if(page.length<200)break;const next=page.at(-1).name||page.at(-1).subdir||'';if(!next||next===marker)throw Error('Storage listing did not advance.');marker=next}if(current!==revision)throw new DOMException('Media loading stopped','AbortError');cache={account:who,items:all,time:Date.now()};if(store)Promise.resolve().then(()=>{if(current===revision&&account()===who)return store.write(who,{items:all,time:cache.time})}).catch(()=>{});return all.slice()})().finally(()=>{if(current===revision){task=null;controller=null}});
   task={account:who,promise};return promise;
  }
  return {get,getCached,reset};
 }
 root.MediaCatalog={create};
})(globalThis);
