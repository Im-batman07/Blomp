'use strict';
(() => {
 const dbName='blomp-pocket-previews',pending=new Map(),jobs=[],inflight=new Map();let running=0,dbPromise;
 const account=()=>document.getElementById('account').textContent.trim().toLowerCase();
 const key=(name)=>account()+'\u0000'+name;
 const signature=item=>item.signature||[item.hash||'',String(item.bytes||0),item.last_modified||''].join(':');
 function database(){return dbPromise ||= new Promise((resolve,reject)=>{const r=indexedDB.open(dbName,1);r.onupgradeneeded=()=>r.result.createObjectStore('previews');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
 async function read(k){try{const db=await database();return await new Promise((resolve,reject)=>{const r=db.transaction('previews').objectStore('previews').get(k);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}catch{return null}}
 async function write(k,v){try{const db=await database();await new Promise((resolve,reject)=>{const tx=db.transaction('previews','readwrite');tx.objectStore('previews').put(v,k);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}catch{}}
 async function resize(source){const bitmap=await createImageBitmap(source);try{const scale=Math.min(1,1280/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Could not create preview')),'image/webp',0.76))}finally{bitmap.close()}}
 function enqueue(fn){return new Promise((resolve,reject)=>{jobs.push({fn,resolve,reject});pump()})}
 function pump(){while(running<3&&jobs.length){const job=jobs.shift();running++;Promise.resolve().then(job.fn).then(job.resolve,job.reject).finally(()=>{running--;pump()})}}
 async function get(item){const owner=account(),k=key(item.name),sig=signature(item),mem=pending.get(k);if(!owner)throw Error('Sign in to load previews');if(mem&&Number(item.bytes)===mem.size){pending.delete(k);const blob=await enqueue(()=>resize(mem.file));await write(k,{signature:sig,blob});return blob}const cached=await read(k);if(cached&&cached.signature===sig&&cached.blob)return cached.blob;const id=k+'\u0000'+sig;if(inflight.has(id))return inflight.get(id);const promise=enqueue(async()=>{if(account()!==owner)throw Error('Account changed');const r=await fetch('/api/content?name='+encodeURIComponent(item.name));if(!r.ok)throw Error('Could not load preview');const blob=await resize(await r.blob());if(account()!==owner)throw Error('Account changed');await write(k,{signature:sig,blob});return blob}).finally(()=>inflight.delete(id));inflight.set(id,promise);return promise}
 const observer='IntersectionObserver'in window?new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);load(entry.target,entry.target._previewItem)}} ,{rootMargin:'150px'}):null;
 async function load(img,item){if(!img.isConnected)return;try{const blob=await get(item);if(!img.isConnected)return;const url=URL.createObjectURL(blob);img.onload=()=>URL.revokeObjectURL(url);img.onerror=()=>{URL.revokeObjectURL(url);img.alt='Preview unavailable'};img.src=url}catch{if(img.isConnected)img.alt='Preview unavailable'}}
 function bind(img,item,lazy=true){img.alt='Loading preview';img.decoding='async';img._previewItem=item;if(lazy&&observer)observer.observe(img);else load(img,item)}
 function prime(file,name){if(!/^image\/(jpeg|png|gif|webp|avif)$/i.test(file.type)&&!/\.(jpe?g|png|gif|webp|avif)$/i.test(file.name))return;const k=key(name);pending.set(k,{size:file.size,file});if(pending.size>100)pending.delete(pending.keys().next().value)}
 window.BlompPreviews={bind,prime,signature};
})();

