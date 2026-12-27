'use strict';
(function(root){
 function create(o){let state={version:null,dirty:false},revision=0,running=null,timer=null,conflict=false,closed=false;
  const metadata=()=>({version:state.version,dirty:state.dirty});
  const populated=x=>!!(x&&(x.groups?.length||Object.keys(x.scanned||{}).length));
  function report(text,isConflict=false){o.status(text,isConflict)}
  function schedule(){if(closed||timer||conflict)return;timer=setTimeout(()=>{timer=null;sync()},10000)}
  function markDirty(){revision++;state.dirty=true;return metadata()}
  function saved(){schedule()}
  async function init(meta){state=meta&&typeof meta.dirty==='boolean'?{version:meta.version||null,dirty:meta.dirty}:{version:null,dirty:populated(o.getIndex())};return sync()}
  async function sync(){if(closed)return;if(running)return running;if(!o.canSync()){report('Online sync is waiting for the current upload.');return}running=Promise.resolve().then(async()=>{try{
   report('Syncing People with Blomp…');const remote=await o.readRemote();if(closed)return;if(!remote||!(remote.etag===null||typeof remote.etag==='string')||(remote.index!==null&&(!remote.index||!Array.isArray(remote.index.groups)||!remote.index.scanned)))throw Error('Invalid online People index.');
   if(!state.dirty){if(remote.index!==null&&remote.etag!==state.version){const seen=revision,applied=await o.applyRemote(remote.index,{version:remote.etag,dirty:false},()=>!closed&&seen===revision);if(!applied){state.dirty=true;await o.saveMeta(metadata());schedule();return}state={version:remote.etag,dirty:false}}else if(remote.index===null&&populated(o.getIndex())){state={version:null,dirty:true};await o.saveMeta(metadata())}else if(remote.index===null&&state.version!==null){state.version=null;await o.saveMeta(metadata())}}
   if(state.dirty){if(remote.etag!==state.version){if(remote.index!==null&&JSON.stringify(remote.index)===JSON.stringify(o.getIndex())){state={version:remote.etag,dirty:false};await o.saveMeta(metadata());conflict=false;report('People synced with Blomp.');return}conflict=true;report('People changed on another device. Choose which version to keep.',true);return}
    const seen=revision,snapshot=JSON.parse(JSON.stringify(o.getIndex())),result=await o.writeRemote(snapshot,state.version);if(closed)return;state.version=result.etag;state.dirty=revision!==seen;await o.saveMeta(metadata());if(state.dirty){report('Syncing recent People changes…');schedule();return}}
   conflict=false;report('People synced with Blomp.');
  }catch(e){if(closed)return;if(e?.status===409){conflict=true;report('People changed on another device. Choose which version to keep.',true)}else report('People saved on this device; online sync failed: '+(e.message||'Try again.'))}finally{running=null}});return running}
  async function useOnline(){if(running||closed)return;running=Promise.resolve().then(async()=>{try{const remote=await o.readRemote();if(!remote.index)throw Error('No online People index was found.');await o.backup(o.getIndex());const seen=revision,applied=await o.applyRemote(remote.index,{version:remote.etag,dirty:false},()=>!closed&&seen===revision);if(!applied)throw Error('Local People data changed. Try again.');state={version:remote.etag,dirty:false};conflict=false;report('Online People loaded. Previous local data was backed up on this device.')}catch(e){if(!closed)report('Could not load online People: '+e.message,true)}});try{await running}finally{running=null}}
  async function useLocal(){if(running||closed)return;let ready=false;running=Promise.resolve().then(async()=>{try{const remote=await o.readRemote();if(remote.index)await o.backup(remote.index);if(closed)return;state={version:remote.etag,dirty:true};await o.saveMeta(metadata());conflict=false;ready=true}catch(e){if(!closed)report('Could not sync this device: '+e.message,true)}});try{await running}finally{running=null}if(ready&&!closed)await sync()}
  function close(){closed=true;if(timer)clearTimeout(timer)}
  return{init,markDirty,saved,sync,useOnline,useLocal,close,metadata};
 }
 root.PeopleSync={create};
})(globalThis);
