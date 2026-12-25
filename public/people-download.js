'use strict';
(() => {
 let busy=false,library;
 function loadLibrary(){return library ||= new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/zip.min.js';script.onload=()=>resolve(window.zip);script.onerror=()=>reject(Error('Could not load ZIP support.'));document.head.append(script)})}
 function safePath(path){const parts=path.split('/');if(!path||path.startsWith('/')||path.includes('\\')||parts.some(x=>!x||x==='.'||x==='..'))throw Error('A photo has an unsupported path.');return path}
 window.downloadPeoplePhotos=async(paths,title)=>{if(busy||!paths.length)return;const button=document.getElementById('people-download');const label=button.textContent;let writable,writer;busy=true;button.disabled=true;try{
  const filename=(title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,80)||'people')+' photos.zip';
  if('showSaveFilePicker'in window){const handle=await showSaveFilePicker({suggestedName:filename,types:[{description:'ZIP archive',accept:{'application/zip':['.zip']}}]});writable=await handle.createWritable()}
  else {if(!confirm('Your browser will build this ZIP in memory. Downloads are limited to 300 MiB in this browser. Continue?'))return;const chunks=[];let total=0;writable=new WritableStream({write(chunk){total+=chunk.byteLength;if(total>300*1024**2)throw Error('ZIP exceeds the 300 MiB browser memory limit. Use a browser that supports saving directly to a file.');chunks.push(chunk)},close(){const url=URL.createObjectURL(new Blob(chunks,{type:'application/zip'}));const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)}})}
  const zip=await loadLibrary();zip.configure({useWebWorkers:false});writer=new zip.ZipWriter(writable,{useWebWorkers:false});let n=0;
  for(const path of [...new Set(paths)]){button.textContent='Downloading '+(++n)+' / '+paths.length;const response=await fetch('/api/content?name='+encodeURIComponent(path));if(!response.ok||!response.body)throw Error('Could not download '+path);await writer.add(safePath(path),response.body,{level:0})}
  button.textContent='Finishing ZIP…';await writer.close();writer=null;writable=null;button.textContent='Download complete';
 }catch(error){if(writable){try{await writable.abort(error)}catch{}}if(error.name!=='AbortError')alert('Download did not finish: '+error.message)}finally{busy=false;button.disabled=false;button.textContent=label}}
})();
