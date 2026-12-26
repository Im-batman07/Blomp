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
 async function uploadZip(file,destination,row,signal,report,state){
  if(local)throw Error('Large ZIP upload is available on the Cloudflare app only.');if(file.size>maxZip)throw Error('ZIP exceeds 20 GiB.');
  const detail=row.querySelector('small');if(!state.start)state.start=await retry(()=>api('/api/large/init',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:destination,size:file.size}),signal}),detail,'ZIP upload',signal);
  const start=state.start;for(let i=state.etags.length;i<start.parts;i++){const offset=i*start.partSize,chunk=file.slice(offset,Math.min(offset+start.partSize,file.size));const etag=await retry(()=>sendPart(chunk,start.ticket,i,loaded=>report(offset+loaded),signal),detail,'part '+(i+1),signal);state.etags.push(etag);report(Math.min(file.size,offset+chunk.size))}
  detail.textContent=' Assembling ZIP in Blomp…';await retry(()=>api('/api/large/finish',{method:'POST',headers:{'Content-Type':'application/json','X-Upload-Ticket':start.ticket},body:JSON.stringify({etags:state.etags}),signal}),detail,'ZIP assembly',signal)
 }
 window.addEventListener('beforeunload',event=>{if(window.blompUploading){event.preventDefault();event.returnValue=''}});
 let scanGeneration=0;
 const idle=()=>new Promise(resolve=>{if('requestIdleCallback' in window)window.requestIdleCallback(resolve,{timeout:2000});else setTimeout(resolve,1000)});
 async function findDuplicates(uploaded,scanId){
  if(uploaded&&!uploaded.length)return;
  try{
   await idle();if(scanId!==scanGeneration||window.blompUploading)return;
   let marker='',all=[];
   do{
    if(scanId!==scanGeneration||window.blompUploading)return;
    const q=new URLSearchParams({recursive:'1',limit:'200'});if(marker)q.set('marker',marker);
    const page=(await api('/api/files?'+q)).items;if(!Array.isArray(page))throw Error('Could not read file list');
    all.push(...page);if(!uploaded)e('duplicate-summary').textContent='Scanning storage… '+all.length+' items checked.';const next=page.length===200?(page.at(-1).name||page.at(-1).subdir):'';
    if(next&&next===marker)throw Error('File listing did not advance');marker=next;
    if(marker)await idle();
   }while(marker);
   if(scanId!==scanGeneration||window.blompUploading)return;
   const catalog=DuplicateCore.index(all),matches=[],byPath=new Map(all.filter(x=>x.name).map(x=>[x.name,x]));
   if(uploaded){
    for(const entry of uploaded){
     const candidates=catalog.names.get(DuplicateCore.basename(entry.original))||[];
     for(const item of candidates)if(item.name!==entry.destination&&Number(item.bytes)===entry.file.size)matches.push({uploaded:entry.destination,existing:item.name,etag:String(item.hash||'').replace(/^"|"$/g,'').toLowerCase(),uploadedTag:String(byPath.get(entry.destination)?.hash||'').replace(/^"|"$/g,'').toLowerCase()});
    }
   }else{
    const groups=new Map();for(const item of all){if(!item.name||item.name.endsWith('/')||item.name.startsWith('.blomp-pocket-segments/'))continue;const tag=String(item.hash||'').replace(/^"|"$/g,'').toLowerCase(),bytes=Number(item.bytes);if(!/^[a-f0-9]{32}$/.test(tag)||!Number.isSafeInteger(bytes)||bytes<0)continue;const key=tag+':'+bytes;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item.name)}
    for(const [key,names] of groups)if(names.length>1){const tag=key.split(':')[0];for(const name of names.slice(1))matches.push({uploaded:name,existing:names[0],etag:tag,uploadedTag:tag})}
   }
   const status=e('duplicate-summary');status.classList.remove('hidden');
   status.textContent=matches.length?matches.length+(uploaded?' possible duplicate match(es) found by name and size.':' duplicate match(es) found by storage checksum.')+' No files were deleted.':uploaded?'Duplicate check complete: no matching names and sizes found.':'Scan complete: no matching storage checksums found.';
   const button=e('duplicate-view'),deleteOpen=e('duplicate-delete-open');button.classList.toggle('hidden',!matches.length);deleteOpen.classList.toggle('hidden',!matches.length);
   const openReview=()=>{
    const root=e('duplicate-results');root.replaceChildren();const candidates=new Map();
    for(const m of matches){if(!candidates.has(m.uploaded))candidates.set(m.uploaded,[]);candidates.get(m.uploaded).push(m)}
    const controls=[];
    for(const [name,pairs] of candidates){
     const match=pairs.find(m=>/^[a-f0-9]{32}$/.test(m.etag)&&m.etag===m.uploadedTag),row=document.createElement('div');row.className='duplicate-row';
     const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.disabled=!match||local;label.append(check,document.createTextNode(' Delete copy: '+name));row.append(label);
     const detail=document.createElement('small');detail.textContent=match?'Keep: '+match.existing+' · matching storage checksum':'Not selectable: same name and size do not confirm identical content.';row.append(detail);root.append(row);
     if(match){controls.push({check,match});check.onchange=()=>{e('duplicate-delete-selected').disabled=!controls.some(x=>x.check.checked)}}
    }
    e('duplicate-delete-selected').disabled=true;e('duplicate-status').textContent='Select copies to delete. Matching storage checksums are required; files with only matching names and sizes cannot be selected. Deletion may be permanent. Select all keeps at least one matching file.'+(local?' Duplicate deletion is only available on the Cloudflare app.':'');
    e('duplicate-select-all').disabled=local||!controls.length;e('duplicate-select-none').disabled=!controls.length;
    e('duplicate-select-all').onclick=()=>{const selected=new Set(),kept=new Set();for(const {check,match} of controls){const eligible=!check.disabled&&!selected.has(match.existing)&&!kept.has(match.uploaded);check.checked=eligible;if(eligible){selected.add(match.uploaded);kept.add(match.existing)}}e('duplicate-delete-selected').disabled=!controls.some(x=>x.check.checked)};
    e('duplicate-select-none').onclick=()=>{for(const {check} of controls)check.checked=false;e('duplicate-delete-selected').disabled=true};
    e('duplicate-delete-selected').onclick=async()=>{
     const chosen=controls.filter(x=>x.check.checked).map(x=>x.match),selected=new Set(chosen.map(x=>x.uploaded));if(!chosen.length||deleting||window.blompUploading)return;
     if(chosen.some(x=>selected.has(x.existing))){e('duplicate-status').textContent='Keep at least one unselected matching file for each selected copy.';return}
     if(!confirm('Permanently delete '+chosen.length+' selected copies? Files may not be recoverable. The listed matching files will be kept.'))return;
     deleting=true;let stopped=false,done=0;const stop=e('stop-delete'),box=e('delete-progress'),ring=e('delete-ring'),status=e('delete-status');e('duplicate-dialog').close();e('upload-open').disabled=true;e('logout').disabled=true;box.classList.remove('hidden');stop.disabled=false;stop.onclick=()=>{stopped=true;stop.disabled=true;status.textContent='Stopping after the current request…'};
     const removed=new Set();try{
      for(const item of chosen){if(stopped)break;status.textContent=`Deleting ${done} of ${chosen.length} selected copies…`;await post('/api/duplicates/delete',{name:item.uploaded,keep:item.existing,etag:item.etag});removed.add(item.uploaded);done++;const percent=Math.round(done/chosen.length*100);ring.textContent=percent+'%';ring.style.setProperty('--progress',percent+'%');ring.setAttribute('aria-valuenow',String(percent))}
      status.textContent=stopped?`Stopped. ${done} of ${chosen.length} copies were deleted.`:`Deleted ${done} selected copies.`;
     }catch(err){status.textContent=`Stopped after deleting ${done} of ${chosen.length}: ${err.message}`}
     finally{for(let i=matches.length-1;i>=0;i--)if(removed.has(matches[i].uploaded)||removed.has(matches[i].existing))matches.splice(i,1);button.classList.toggle('hidden',!matches.length);deleteOpen.classList.toggle('hidden',!matches.length);e('duplicate-summary').textContent=matches.length+' possible duplicate match(es) remaining.';stop.disabled=true;deleting=false;e('upload-open').disabled=false;e('logout').disabled=false;await refresh();usage()}
    };
    e('duplicate-dialog').showModal();
   };
   button.onclick=openReview;deleteOpen.onclick=openReview;
  }catch(err){if(scanId===scanGeneration&&!window.blompUploading){const status=e('duplicate-summary');status.classList.remove('hidden');status.textContent='Duplicate check could not finish: '+err.message}}
 }
 e('duplicate-scan').onclick=()=>{if(window.blompUploading||deleting){message('Wait for the current upload or deletion to finish before scanning.');return}const id=++scanGeneration;e('uploads').classList.remove('hidden');e('duplicate-summary').classList.remove('hidden');e('duplicate-summary').textContent='Scanning storage…';e('duplicate-view').classList.add('hidden');e('duplicate-delete-open').classList.add('hidden');findDuplicates(null,id)};
 e('duplicate-close').onclick=()=>e('duplicate-dialog').close();
 e('upload-complete-close').onclick=()=>e('upload-complete').close();
 let session=null;
 // A modest number of parallel requests keeps the connection busy without a bandwidth cap.
 const concurrency=12;
 function updateSession(s){
  const now=Date.now(),paused=s.pauseState!=='running',elapsed=(now-s.started-s.pausedMs-(paused?now-s.pausedAt:0))/1000,rate=elapsed>0?s.doneBytes/elapsed:0,left=rate>0?Math.max(0,Math.ceil((s.totalBytes-s.doneBytes)/rate)):0;
  s.bar.value=s.totalBytes?Math.min(100,s.doneBytes/s.totalBytes*100):0;
  s.info.textContent=`${s.success} / ${s.entries.length} uploaded · ${Math.round(s.bar.value)}% · ${paused?'Paused':rate?size(rate)+'/s':'Calculating speed'} · ${paused?'Press Start uploads to continue':rate?'about '+(left>=60?Math.ceil(left/60)+' min':left+' sec')+' left':'calculating time'}${s.failed?' · '+s.failed+' failed':''}`;
 }
 async function transfer(s,entry){
  const {file,path,target}=entry,original=target+path;if(!entry.destination){entry.destination=original;if(s.used.has(entry.destination))entry.destination=DuplicateCore.copyName(entry.destination,s.used);else s.used.add(entry.destination)}
  const report=value=>{value=Math.max(0,Math.min(file.size,value));s.doneBytes+=value-(entry.loaded||0);entry.loaded=value;updateSession(s)};
  const detail=document.createElement('small'),dummy={querySelector:()=>detail};
  try{
   for(let attempt=0;;attempt++){
    try{if(file.size>maxSimple){if(!file.name.toLowerCase().endsWith('.zip'))throw Error('Files over 95 MiB must be ZIP archives.');entry.zip ||= {start:null,etags:[]};await uploadZip(file,entry.destination,dummy,s.controller.signal,report,entry.zip)}else{entry.uploadId ||= crypto.randomUUID();entry.attempts ||= 0;await retry(()=>upload(file,entry.destination,dummy,'',entry.uploadId,s.controller.signal,report,entry.attempts++>0),detail,'file upload',s.controller.signal)}break}
    catch(err){if(err.status!==409||attempt>=100||s.controller.signal.aborted)throw err;entry.destination=DuplicateCore.copyName(original,s.used);entry.uploadId=null;entry.attempts=0;entry.zip=null;report(0)}
   }
   report(file.size);s.success++;s.uploaded.push({file,original,destination:entry.destination});
   try{BlompPreviews.prime(file,entry.destination)}catch{}
  }catch(err){
   if(s.pauseState!=='running'&&!s.cancelled){const zip=entry.zip,confirmed=zip?.start?Math.min(file.size,zip.etags.length*zip.start.partSize):0;report(confirmed);s.retryQueue.push(entry)}
   else if(!s.cancelled){s.failed++;s.errors.push(path+': '+err.message)}
  }
  updateSession(s);
 }
 async function finish(s){
  if(session!==s||s.finishing)return;s.finishing=true;session=null;window.blompUploading=false;window.dispatchEvent(new Event('blomp-upload-idle'));e('stop-upload').disabled=true;e('cancel-upload').classList.add('hidden');e('logout').disabled=false;
  updateSession(s);if(s.errors.length)s.info.textContent+=' · '+s.errors.slice(0,3).join('; ')+(s.errors.length>3?' …':'');
  const summary=`${s.success} of ${s.entries.length} files uploaded${s.failed?'; '+s.failed+' failed':''}${s.cancelled?' (cancelled)':''}.`;
  message(summary);e('upload-complete-title').textContent=s.cancelled?'Upload cancelled':s.failed?'Upload finished with errors':'Upload complete';e('upload-complete-message').textContent=summary+(s.errors.length?' '+s.errors.slice(0,3).join('; ')+(s.errors.length>3?' …':''):'');
  e('upload-complete').showModal();
  try{await refresh();usage();if(s.success)window.dispatchEvent(new Event('blomp-upload-complete'));findDuplicates(s.uploaded,s.scanId)}finally{s.resolve()}
 }
 function pump(s){
  if(session!==s)return;
  if(s.cancelled){if(s.active===0)finish(s);return}
  if(s.pauseState!=='running'){
   if(s.active===0){s.pauseState='paused';e('stop-upload').disabled=false;e('stop-upload').textContent='Start uploads';updateSession(s);message('Uploads paused. Press Start uploads to continue. Keep this page open.')}
   return;
  }
  while(s.active<concurrency&&(s.retryQueue.length||s.next<s.entries.length)){
   const entry=s.retryQueue.length?s.retryQueue.shift():s.entries[s.next++];s.active++;
   transfer(s,entry).finally(()=>{s.active--;pump(s)});
  }
  if(s.active===0&&!s.retryQueue.length&&s.next===s.entries.length)finish(s);
 }
 function createSession(){
  const root=e('upload-list');root.replaceChildren();const row=document.createElement('div');row.className='upload-row';const info=document.createElement('small'),bar=document.createElement('progress');bar.max=100;bar.value=0;row.append(info,bar);root.append(row);
  const s={scanId:++scanGeneration,controller:new AbortController(),entries:[],retryQueue:[],used:new Set(),uploaded:[],errors:[],info,bar,active:0,next:0,success:0,failed:0,totalBytes:0,doneBytes:0,started:Date.now(),pausedAt:0,pausedMs:0,pauseState:'running',cancelled:false,finishing:false};
  s.completion=new Promise(resolve=>{s.resolve=resolve});window.blompUploading=true;window.dispatchEvent(new Event('blomp-upload-start'));e('logout').disabled=true;e('uploads').classList.remove('hidden');e('duplicate-summary').classList.add('hidden');e('duplicate-view').classList.add('hidden');e('duplicate-delete-open').classList.add('hidden');const toggle=e('stop-upload');toggle.disabled=false;toggle.textContent='Stop uploads';e('cancel-upload').classList.remove('hidden');
  toggle.onclick=()=>{if(session!==s||s.cancelled)return;if(s.pauseState==='running'){s.pauseState='pausing';s.pausedAt=Date.now();toggle.disabled=true;toggle.textContent='Pausing…';s.controller.abort();message('Pausing uploads…');pump(s)}else if(s.pauseState==='paused'){s.pausedMs+=Date.now()-s.pausedAt;s.pauseState='running';s.controller=new AbortController();toggle.textContent='Stop uploads';message('Uploads resumed.');updateSession(s);pump(s)}};
  e('cancel-upload').onclick=()=>{if(session!==s||s.cancelled||!confirm('Cancel all remaining uploads? Completed files stay in Blomp; active files may already have been saved.'))return;s.cancelled=true;s.controller.abort();toggle.disabled=true;e('cancel-upload').disabled=true;message('Cancelling remaining uploads…');pump(s)};e('cancel-upload').disabled=false;return s;
 }
 e('upload-start').onclick=()=>{
  if(!queue.length||window.blompScanning)return;
  if(!session)session=createSession();const s=session,target=view==='files'?prefix:'',selected=queue;queue=[];e('upload-dialog').close();
  for(const entry of selected){s.entries.push({...entry,target});s.totalBytes+=entry.file.size}updateSession(s);if(s.pauseState==='running')pump(s);else message('Files added to the paused queue. Press Start uploads to continue.');return s.completion;
 };
})();
