'use strict';
(() => {
 const e=id=>document.getElementById(id);let queue=[],review=[],checking=false,reviewTarget='',occupied=new Set();
 const maxSimple=95*1024**2,maxZip=20*1024**3;
 const local=location.hostname==='localhost'||location.hostname==='127.0.0.1';
 function renderQueue(){
  const names=new Set();for(const entry of queue){names.add(entry.path.split('/')[0]);if(names.size>=4)break}const label=[...names].slice(0,3).join(', ')+(names.size>3?' …':'');
  e('upload-selection').textContent=queue.length?label+' · '+queue.length+' files selected · '+size(queue.reduce((n,x)=>n+x.file.size,0)):'No files selected.';
  e('upload-start').disabled=!queue.length;
  e('upload-queue').replaceChildren();
 }
 function addFiles(input){for(const file of input.files){const path=file.webkitRelativePath||file.name;queue.push({file,path})}input.value='';renderQueue()}
 e('upload-open').onclick=()=>{if(window.blompScanning){message('Stop the people scan before uploading.');return}renderQueue();e('upload-dialog').showModal()};
 e('upload-close').onclick=()=>e('upload-dialog').close();
 e('choose-files').onclick=()=>e('files').click();e('choose-folder').onclick=()=>e('folder-files').click();
 e('files').onchange=()=>addFiles(e('files'));e('folder-files').onchange=()=>addFiles(e('folder-files'));
 e('upload-clear').onclick=()=>{queue=[];renderQueue()};
 // Wait and retry transient failures. Successfully completed ZIP parts are retained.
 function retryable(error){return error instanceof TypeError || error.status===408 || error.status===429 || error.status>=500}
 function waitToRetry(ms,signal){return new Promise((resolve,reject)=>{if(signal?.aborted)return reject(new DOMException('Upload stopped','AbortError'));let done=false;const finish=()=>{if(done)return;done=true;clearTimeout(timer);window.removeEventListener('online',finish);signal?.removeEventListener('abort',abort);resolve()},abort=()=>{if(done)return;done=true;clearTimeout(timer);window.removeEventListener('online',finish);reject(new DOMException('Upload stopped','AbortError'))};const timer=setTimeout(finish,ms);window.addEventListener('online',finish,{once:true});signal?.addEventListener('abort',abort,{once:true})})}
 async function retry(task,detail,description,signal){let attempt=0;for(;;){if(signal?.aborted)throw new DOMException('Upload stopped','AbortError');try{return await task()}catch(error){if(signal?.aborted)throw new DOMException('Upload stopped','AbortError');if(!retryable(error))throw error;const delay=Math.min(30000,1000*2**Math.min(attempt++,5));detail.textContent=' Connection interrupted. Waiting to resume '+description+'… Keep this page open.';await waitToRetry(delay,signal);detail.textContent=' Retrying '+description+'…'}}}
 function sendPart(blob,ticket,i,onProgress,signal){return new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('PUT','/api/large/part?index='+i);x.setRequestHeader('X-Upload-Ticket',ticket);x.setRequestHeader('Content-Type','application/octet-stream');x.upload.onprogress=event=>{if(event.lengthComputable)onProgress(event.loaded)};if(signal?.aborted){reject(new DOMException('Upload stopped','AbortError'));return}const abort=()=>x.abort();signal?.addEventListener('abort',abort,{once:true});x.onloadend=()=>signal?.removeEventListener('abort',abort);x.onabort=()=>reject(new DOMException('Upload stopped','AbortError'));x.onload=()=>{let d={};try{d=JSON.parse(x.responseText)}catch{}if(x.status<200||x.status>=300){const error=Error(d.error||'Part upload failed');error.status=x.status;reject(error)}else if(typeof d.etag==='string')resolve(d.etag);else reject(Error('Unexpected server response'))};x.onerror=()=>reject(new TypeError('Network interrupted'));x.ontimeout=()=>reject(new TypeError('Network timed out'));x.send(blob)})}
 function meter(file,row){const start=Date.now(),detail=row.querySelector('small'),bar=row.querySelector('progress');return loaded=>{const elapsed=(Date.now()-start)/1000,rate=elapsed>0?loaded/elapsed:0,remaining=rate>0?Math.ceil((file.size-loaded)/rate):0;bar.value=file.size?loaded/file.size*100:0;detail.textContent=' '+Math.round(bar.value)+'% · '+(rate?size(rate)+'/s':'Calculating speed')+' · '+(rate?'about '+(remaining>=60?Math.ceil(remaining/60)+' min':remaining+' sec')+' left':'calculating time')}}
 async function uploadZip(file,destination,row,signal,report){if(local)throw Error('Large ZIP upload is available on the Cloudflare app only.');if(file.size>maxZip)throw Error('ZIP exceeds 20 GiB.');const detail=row.querySelector('small');const start=await retry(()=>api('/api/large/init',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:destination,size:file.size}),signal}),detail,'ZIP upload',signal),etags=[];for(let i=0;i<start.parts;i++){const offset=i*start.partSize,chunk=file.slice(offset,Math.min(offset+start.partSize,file.size));const etag=await retry(()=>sendPart(chunk,start.ticket,i,loaded=>report(offset+loaded),signal),detail,'part '+(i+1),signal);etags.push(etag);report(Math.min(file.size,offset+chunk.size))}detail.textContent=' Assembling ZIP in Blomp…';await retry(()=>api('/api/large/finish',{method:'POST',headers:{'Content-Type':'application/json','X-Upload-Ticket':start.ticket},body:JSON.stringify({etags}),signal}),detail,'ZIP assembly',signal)}
 window.addEventListener('beforeunload',event=>{if(window.blompUploading){event.preventDefault();event.returnValue=''}});
 let scanGeneration=0;
 const idle=()=>new Promise(resolve=>{if('requestIdleCallback' in window)window.requestIdleCallback(resolve,{timeout:2000});else setTimeout(resolve,1000)});
 async function findDuplicates(uploaded,scanId){
  if(!uploaded.length)return;
  try{
   await idle();if(scanId!==scanGeneration||window.blompUploading)return;
   let marker='',all=[];
   do{
    if(scanId!==scanGeneration||window.blompUploading)return;
    const q=new URLSearchParams({recursive:'1',limit:'200'});if(marker)q.set('marker',marker);
    const page=(await api('/api/files?'+q)).items;if(!Array.isArray(page))throw Error('Could not read file list');
    all.push(...page);const next=page.length===200?(page.at(-1).name||page.at(-1).subdir):'';
    if(next&&next===marker)throw Error('File listing did not advance');marker=next;
    if(marker)await idle();
   }while(marker);
   if(scanId!==scanGeneration||window.blompUploading)return;
   const catalog=DuplicateCore.index(all),matches=[];
   for(const entry of uploaded){
    const candidates=catalog.names.get(DuplicateCore.basename(entry.original))||[];
    for(const item of candidates)if(item.name!==entry.destination&&Number(item.bytes)===entry.file.size)matches.push({uploaded:entry.destination,existing:item.name});
   }
   const status=e('duplicate-summary');status.classList.remove('hidden');
   status.textContent=matches.length?matches.length+' possible duplicate match(es) found by name and size. No files were deleted.':'Duplicate check complete: no matching names and sizes found.';
   const button=e('duplicate-view');button.classList.toggle('hidden',!matches.length);
   button.onclick=()=>{const root=e('duplicate-results');root.replaceChildren();for(const m of matches.slice(0,200)){const row=document.createElement('div');row.className='duplicate-row';row.textContent=m.uploaded+' ↔ '+m.existing;root.append(row)}e('duplicate-status').textContent='Possible matches by name and size only; contents were not verified. '+(matches.length>200?'Showing the first 200.':'');e('duplicate-dialog').showModal()};
  }catch(err){if(scanId===scanGeneration&&!window.blompUploading){const status=e('duplicate-summary');status.classList.remove('hidden');status.textContent='Duplicate check could not finish: '+err.message}}
 }
 e('duplicate-close').onclick=()=>e('duplicate-dialog').close();
 e('upload-complete-close').onclick=()=>e('upload-complete').close();
 e('upload-start').onclick=async()=>{
  if(!queue.length||window.blompUploading||window.blompScanning)return;
  const scanId=++scanGeneration,target=view==='files'?prefix:'',chosen=queue;queue=[];
  window.blompUploading=true;e('upload-dialog').close();e('upload-open').disabled=true;e('logout').disabled=true;
  e('uploads').classList.remove('hidden');e('duplicate-summary').classList.add('hidden');e('duplicate-view').classList.add('hidden');
  const root=e('upload-list');root.replaceChildren();const row=document.createElement('div');row.className='upload-row';
  const info=document.createElement('small'),bar=document.createElement('progress');bar.max=100;bar.value=0;row.append(info,bar);root.append(row);
  const controller=new AbortController(),progress=new Map(),used=new Set(),uploaded=[],errors=[];
  let next=0,success=0,failed=0;const total=chosen.reduce((n,x)=>n+x.file.size,0),started=Date.now();
  const update=()=>{const done=[...progress.values()].reduce((n,x)=>n+x,0),elapsed=(Date.now()-started)/1000,rate=elapsed>0?done/elapsed:0,left=rate>0?Math.ceil((total-done)/rate):0;bar.value=total?Math.min(100,done/total*100):0;info.textContent=`${success} / ${chosen.length} uploaded · ${Math.round(bar.value)}% · ${rate?size(rate)+'/s':'Calculating speed'} · ${rate?'about '+(left>=60?Math.ceil(left/60)+' min':left+' sec')+' left':'calculating time'}${failed?' · '+failed+' failed':''}`};
  e('stop-upload').disabled=false;e('stop-upload').onclick=()=>{controller.abort();e('stop-upload').disabled=true;message('Stopping uploads. Check Blomp to see whether active files finished.')};update();
  async function run(){while(!controller.signal.aborted){const index=next++;if(index>=chosen.length)return;const {file,path}=chosen[index];let destination=target+path;if(used.has(destination))destination=DuplicateCore.copyName(destination,used);else used.add(destination);const report=loaded=>{progress.set(index,loaded);update()};const detail=document.createElement('small'),dummy={querySelector:()=>detail};try{
    for(let attempt=0;;attempt++){
     try{if(file.size>maxSimple){if(!file.name.toLowerCase().endsWith('.zip'))throw Error('Files over 95 MiB must be ZIP archives.');await uploadZip(file,destination,dummy,controller.signal,report)}else{const uploadId=crypto.randomUUID();await retry(()=>upload(file,destination,dummy,'',uploadId,controller.signal,report),detail,'file upload',controller.signal)}break}
     catch(err){if(err.status!==409||attempt>=100||controller.signal.aborted)throw err;destination=DuplicateCore.copyName(target+path,used);report(0)}
    }
    report(file.size);success++;uploaded.push({file,original:target+path,destination});BlompPreviews.prime(file,destination);
   }catch(err){failed++;errors.push(path+': '+(controller.signal.aborted?'Stopped; check whether it was saved':err.message));}update();}}
  try{await Promise.all(Array.from({length:Math.min(3,chosen.length)},()=>run()))}
  finally{e('stop-upload').disabled=true;window.blompUploading=false;e('upload-open').disabled=false;e('logout').disabled=false;update();if(errors.length){info.textContent+=' · '+errors.slice(0,3).join('; ')+(errors.length>3?' …':'');}const stopped=controller.signal.aborted,summary=`${success} of ${chosen.length} files uploaded${failed?'; '+failed+' failed':''}${stopped?' (stopped)':''}.`;message(summary);e('upload-complete-title').textContent=stopped?'Upload stopped':failed?'Upload finished with errors':'Upload complete';e('upload-complete-message').textContent=summary+(errors.length?' '+errors.slice(0,3).join('; ')+(errors.length>3?' …':''):'');e('upload-complete').showModal();await refresh();usage();if(success)window.dispatchEvent(new Event('blomp-upload-complete'));findDuplicates(uploaded,scanId)}
 };
})();
