'use strict';
(function(root){
 function create({owner,listPage,progress=()=>{},ttl=300000}){
  let cache=null,task=null,controller=null,revision=0;
  function reset(){revision++;cache=null;if(controller)controller.abort();controller=null;task=null}
  function get(){
   const account=String(owner()||'').trim().toLowerCase();if(!account)return Promise.reject(Error('Sign in to load media.'));
   if(cache&&cache.account===account&&Date.now()-cache.time<ttl)return Promise.resolve(cache.items.slice());
   if(task&&task.account===account)return task.promise;
   if(task||cache?.account&&cache.account!==account)reset();
   const current=++revision,abort=new AbortController();controller=abort;
   const promise=(async()=>{let marker='',all=[];for(;;){const page=await listPage(marker,abort.signal);if(abort.signal.aborted||current!==revision||String(owner()||'').trim().toLowerCase()!==account)throw new DOMException('Media loading stopped','AbortError');if(!Array.isArray(page))throw Error('Could not read the storage file list.');all.push(...page.filter(x=>x.name&&!x.name.endsWith('/')&&!['.blomp-pocket-segments/','.blomp-pocket-data/'].some(p=>x.name.startsWith(p))));progress(all.length);if(page.length<200)break;const next=page.at(-1).name||page.at(-1).subdir||'';if(!next||next===marker)throw Error('Storage listing did not advance.');marker=next}if(current!==revision)throw new DOMException('Media loading stopped','AbortError');cache={account,items:all,time:Date.now()};return all.slice()})().finally(()=>{if(current===revision){task=null;controller=null}});
   task={account,promise};return promise;
  }
  return {get,reset};
 }
 root.MediaCatalog={create};
})(globalThis);
