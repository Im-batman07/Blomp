'use strict';
(() => {
 const e=id=>document.getElementById(id);let queue=[],review=[],checking=false,reviewTarget='',occupied=new Set(),failures=[];const folderScans=new Set();
 const maxSimple=95*1024**2,maxZip=1000*95*1024**2;
 async function readUploadBlob(file,start,end,signal){return file.driveFile?await file.read(start,end,signal):file.slice(start,end)}
 async function driveTransfer(path,file,data,signal,ticket){if(local)throw Error('Direct Google Drive transfer is available on the online app only.');if(typeof file.direct!=='function')throw Error('Reconnect Google Drive and select the folder again.');const {id,version,token}=file.direct(),headers={'Content-Type':'application/json','X-Drive-Token':token};if(ticket)headers['X-Upload-Ticket']=ticket;return api(path,{method:'POST',headers,body:JSON.stringify({id,version,size:file.size,...data}),signal})}
 async function sendDrivePart(file,ticket,index,signal){const result=await driveTransfer('/api/drive/part',file,{index},signal,ticket);if(!/^[a-f0-9]{32}$/i.test(result.etag||''))throw Error('Unexpected server response.');return result.etag}

 const local=location.hostname==='localhost'||location.hostname==='127.0.0.1';
 function renderQueue(){
  const names=new Set();for(const entry of queue){names.add(entry.path.split('/')[0]);if(names.size>=4)break}const label=[...names].slice(0,3).join(', ')+(names.size>3?' …':'');
  const scans=[...folderScans].filter(x=>!x.started&&!x.cancelled);e('upload-selection').textContent=(queue.length?label+' · '+queue.length+' files selected · '+size(queue.reduce((n,x)=>n+x.file.size,0)):'No files selected.')+(scans.length?' · Reading: '+scans.map(x=>x.choice.root+' ('+x.count+')').join(', '):'');
  e('upload-start').disabled=!queue.length&&!scans.length;
  e('upload-queue').replaceChildren();
 }
 async function folderExists(target,root){
  const path=target+root+'/';if(session?.entries.some(x=>(x.target+x.path).startsWith(path))||session?.pendingSelection.some(x=>(x.target+x.path).startsWith(path))||queue.some(x=>(x.target+x.path).startsWith(path))||[...folderScans].some(x=>!x.cancelled&&x.target+x.choice.root+'/'===path))return true;
  const q=new URLSearchParams({recursive:'1',prefix:path,limit:'1'}),result=await api('/api/files?'+q);
  if(!Array.isArray(result.items))throw Error('Could not check the destination folder.');return result.items.some(x=>(x.name||x.subdir||'').startsWith(path));
 }
 function chooseFolderAction(path){return new Promise(resolve=>{const dialog=e('folder-conflict');e('folder-conflict-message').textContent='“'+path+'” already exists. Rename creates a different folder. Replace changes matching files and keeps other existing files. Merge keeps different files and skips files verified to be identical.';let settled=false;const onCancel=event=>{event.preventDefault();finish('cancel')};const finish=value=>{if(settled)return;settled=true;dialog.removeEventListener('cancel',onCancel);dialog.close();resolve(value)};e('folder-rename').onclick=()=>finish('rename');e('folder-replace').onclick=()=>finish('replace');e('folder-merge').onclick=()=>finish('merge');e('folder-cancel').onclick=()=>finish('cancel');dialog.addEventListener('cancel',onCancel);dialog.showModal()})}
 async function folderChoice(target,original){let root=original,mode='new';while(await folderExists(target,root)){const action=await chooseFolderAction(target+root+'/');if(action==='cancel')return null;if(action==='rename'){const value=prompt('Enter a new folder name:',root+' (copy)');if(value===null)return null;const name=value.trim();if(!name||name.includes('/')||name.includes('\\')||name==='.'||name==='..'){message('Enter a valid folder name.');return null}root=name;continue}if(action==='replace'&&!confirm('Replace matching files in “'+target+root+'/”? Previous versions may not be recoverable; other existing files will be kept.'))return null;if(action==='merge'&&!confirm('Merge into “'+target+root+'/”? Identical files will be skipped; different files will be kept.'))return null;mode=action;break}return {root,mode}}
 function addRecords(records,target,choice,original){for(const record of records){let path=record.path;if(choice&&original&&path.startsWith(original+'/'))path=choice.root+path.slice(original.length);queue.push({file:record.file,handle:record.handle||null,permissionHandle:record.permissionHandle||record.handle||null,permissionKey:record.permissionKey||null,path,target,mode:choice?.mode||'new'})}renderQueue()}
 async function addFiles(input,isFolder){
  const files=Array.from(input.files),target=view==='files'?prefix:'';input.value='';if(!files.length)return;const root=isFolder?files[0].webkitRelativePath?.split('/')[0]:null;
  try{const choice=root?await folderChoice(target,root):null;if(root&&!choice)return;addRecords(files.map(file=>({file,path:file.webkitRelativePath||file.name})),target,choice,root)}catch(err){message('Could not check the folder: '+err.message)}
 }
 async function walkFolder(dir,path,emit,permissionHandle,permissionKey,scan){
  const pending=new Set(),results=new Map();let firstError=null,number=0,next=0;async function read(handle,name,index){try{const file=await handle.getFile();results.set(index,{file,path:name,handle,permissionHandle,permissionKey});while(results.has(next)&&!scan.cancelled){emit(results.get(next));results.delete(next++)}}catch(err){firstError ||= err}}
  async function enumerate(folder,base){for await(const handle of folder.values()){if(scan.cancelled||firstError)return;const name=base+'/'+handle.name;if(handle.kind==='directory')await enumerate(handle,name);else if(handle.kind==='file'){const task=read(handle,name,number++);pending.add(task);task.finally(()=>pending.delete(task));if(pending.size>=12)await Promise.race(pending)}}}
  try{await enumerate(dir,path)}finally{await Promise.all(pending)}if(firstError)throw firstError;
 }
 function scanBatch(scan){if(scan.timer){clearTimeout(scan.timer);scan.timer=null}if(!scan.buffer.length||scan.cancelled)return;const batch=scan.buffer.splice(0);if(!scan.started){addRecords(batch,scan.target,scan.choice,scan.original);return}const entries=batch.map(record=>({file:record.file,handle:record.handle,permissionHandle:record.permissionHandle,permissionKey:record.permissionKey,path:scan.choice.root+record.path.slice(scan.original.length),target:scan.target,mode:scan.choice.mode}));const owner=scan.session;scan.chain=owner.addChain=owner.addChain.then(()=>{if(!scan.cancelled&&session===owner&&!owner.cancelled)return startEntries(entries,true)}).catch(err=>{scan.cancelled=true;owner.scanErrors.push(scan.original+': '+err.message);message('Could not add selected files: '+err.message)})}
 function startFolderScan(handle,target,choice){const scan={target,choice,original:handle.name,started:false,cancelled:false,buffer:[],count:0,timer:null,chain:Promise.resolve(),session:null};folderScans.add(scan);renderQueue();const add=record=>{if(scan.cancelled)return;scan.count++;scan.buffer.push(record);if(scan.buffer.length>=30)scanBatch(scan);else if(!scan.timer)scan.timer=setTimeout(()=>scanBatch(scan),150);if(scan.count%30===0)renderQueue()};
  (async()=>{try{await walkFolder(handle,handle.name,add,handle,crypto.randomUUID(),scan);scanBatch(scan)}catch(err){if(!scan.cancelled){const detail=scan.original+': '+err.message;if(scan.started&&scan.session)scan.session.scanErrors.push(detail);message('Some files could not be read: '+detail)}}finally{if(!scan.cancelled)scanBatch(scan);if(scan.timer)clearTimeout(scan.timer);await scan.chain;folderScans.delete(scan);if(scan.started&&scan.session){scan.session.pendingScans--;if(session===scan.session){if(!scan.session.pendingScans)e('upload-recovery-status').textContent=scan.session.recovery?'Refresh recovery is enabled. File access may be requested.':'Refresh recovery is unavailable for this selection. Keep this page open.';pump(scan.session)}}renderQueue()}})();return scan;
 }

 let driveClient=null,driveStack=[],driveLoading=false,driveSequence=0,driveAbort=null;
 const driveId='1068756815530-l6g6f16dti7552kd1ae304dpkeooelhd.apps.googleusercontent.com';
 function loadGoogleIdentity(){if(window.google?.accounts?.oauth2)return Promise.resolve();return new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.onload=resolve;script.onerror=()=>reject(Error('Could not load Google login.'));document.head.append(script)})}
 e('drive-open').onclick=async()=>{if(window.blompMoving||window.blompScanning)return;e('upload-dialog').close();e('drive-dialog').showModal();e('drive-status').textContent='Loading Google login…';e('drive-connect').disabled=true;try{await loadGoogleIdentity();e('drive-connect').disabled=false;e('drive-status').textContent=''}catch(err){e('drive-status').textContent=err.message}};
 e('drive-close').onclick=()=>{driveSequence++;driveAbort?.abort();e('drive-dialog').close();e('upload-dialog').showModal()};
 e('drive-connect').onclick=()=>{if(!window.google?.accounts?.oauth2)return;const token=google.accounts.oauth2.initTokenClient({client_id:driveId,scope:'https://www.googleapis.com/auth/drive.readonly',callback:async response=>{if(response.error||!response.access_token){e('drive-status').textContent='Google Drive access was not granted.';return}if(driveClient)driveClient.token=response.access_token;else driveClient=new DriveImportCore.Client(response.access_token);driveStack=[{id:'root',name:'My Drive'}];e('drive-browser').classList.remove('hidden');e('drive-connect').textContent='Reconnect Google Drive';await renderDriveFolders()},error_callback:()=>{e('drive-status').textContent='Google login was closed or blocked.'}});token.requestAccessToken({prompt:'consent'})};
 async function renderDriveFolders(){const seq=++driveSequence,node=driveStack.at(-1),list=e('drive-folders');list.replaceChildren();e('drive-current').textContent=node.name;e('drive-back').disabled=driveStack.length<=1;e('drive-select').disabled=true;e('drive-status').textContent='Loading folders…';try{const folders=await driveClient.list(node.id,{foldersOnly:true});if(seq!==driveSequence||!e('drive-dialog').open)return;folders.sort((a,b)=>a.name.localeCompare(b.name));for(const item of folders){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=item.name+' ›';b.onclick=()=>{driveStack.push({id:item.id,name:item.name});renderDriveFolders()};list.append(b)}e('drive-select').disabled=driveStack.length<=1;e('drive-status').textContent=folders.length?'Choose a folder.':'No subfolders.'}catch(err){if(seq===driveSequence)e('drive-status').textContent=err.message}}
 e('drive-back').onclick=()=>{if(driveStack.length>1){driveStack.pop();renderDriveFolders()}};
 function signInForDrive(){const email=e('account').textContent.trim(),dialog=e('drive-auth-dialog'),password=e('drive-auth-password'),status=e('drive-auth-status'),submit=e('drive-auth-submit');if(!email)throw Error('Sign in to Blomp before importing.');e('drive-auth-email').value=email;password.value='';status.textContent='';submit.disabled=false;return new Promise(resolve=>{let settled=false;function finish(ok){if(settled)return;settled=true;password.value='';dialog.removeEventListener('cancel',cancel);if(dialog.open)dialog.close();resolve(ok)}function cancel(event){event?.preventDefault();finish(false)}e('drive-auth-cancel').onclick=cancel;dialog.addEventListener('cancel',cancel);e('drive-auth-form').onsubmit=async event=>{event.preventDefault();if(settled||submit.disabled)return;submit.disabled=true;status.textContent='Signing in…';try{await post('/api/login',{email,password:password.value});if(!settled)finish(true)}catch(err){if(!settled)status.textContent=err.message||'Could not sign in to Blomp.'}finally{password.value='';submit.disabled=false}};dialog.showModal();password.focus()})}
 async function driveFolderChoice(target,root){try{return await folderChoice(target,root)}catch(err){if(err.status!==401)throw err;const signedIn=await signInForDrive();if(!signedIn)return null;return folderChoice(target,root)}}
 e('drive-select').onclick=async()=>{if(driveLoading||driveStack.length<=1)return;driveLoading=true;driveAbort=new AbortController();const seq=driveSequence;e('drive-select').disabled=true;const folder=driveStack.at(-1),target=view==='files'?prefix:'',rootName=DriveImportCore.clean(folder.name);try{const choice=await driveFolderChoice(target,rootName);if(!choice)return;e('drive-status').textContent='Reading selected folder…';const result=await driveClient.walk(folder,driveAbort.signal,n=>{e('drive-status').textContent='Reading folder… '+n+' files found.'});if(seq!==driveSequence||driveAbort.signal.aborted)return;if(!result.files.length){e('drive-status').textContent='No files could be imported.'+(result.unsupported.length?' '+result.unsupported.join('; '):'');return}addRecords(result.files,target,choice,rootName);e('drive-dialog').close();e('upload-dialog').showModal();message(result.files.length+' Drive files added.'+(result.unsupported.length?' '+result.unsupported.length+' could not be imported: '+result.unsupported.join('; '):''));e('upload-selection').textContent+=result.unsupported.length?' · '+result.unsupported.length+' items could not be imported; see message':''}catch(err){e('drive-status').textContent=err.message}finally{driveLoading=false;driveAbort=null;e('drive-select').disabled=driveStack.length<=1}};
 e('upload-open').onclick=()=>{if(window.blompMoving){message('Wait for the folder move to finish.');return}if(window.blompScanning){message('Stop the people scan before uploading.');return}renderQueue();e('upload-dialog').showModal()};
 e('upload-close').onclick=()=>e('upload-dialog').close();
 // Import goes through the existing queue and never starts an upload without a click.
 e('photo-import-open').onclick=()=>{if(window.blompScanning){message('Stop the people scan before uploading.');return}e('photo-import-dialog').showModal()};
 e('photo-import-close').onclick=()=>e('photo-import-dialog').close();
 e('photo-import-choose').onclick=()=>e('photo-import-files').click();
 e('photo-import-files').onchange=()=>{const input=e('photo-import-files'),files=Array.from(input.files);input.value='';if(!files.length)return;addRecords(files.map(file=>({file,path:file.name})), '');e('photo-import-status').textContent=files.length+' photo(s) added to the upload queue.'};
 e('photo-import-review').onclick=()=>{e('photo-import-dialog').close();renderQueue();e('upload-dialog').showModal()};
 const importTypes={'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/webp':'webp','image/avif':'avif'};
 async function photoFromLink(raw){
  let url;try{url=new URL(raw)}catch{throw Error('Enter a valid image link.')}
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.hostname==='localhost'||url.hostname.endsWith('.localhost')||url.hostname.endsWith('.local')||/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)||url.hostname.startsWith('['))throw Error('Use a public HTTPS image link.');
  let response;try{response=await fetch(url.href,{credentials:'omit',mode:'cors',referrerPolicy:'no-referrer',redirect:'error'})}catch{throw Error('Cannot access this link. The source must allow browser access and must not redirect. Download the photo and choose it instead.')}
  if(!response.ok)throw Error('The source returned HTTP '+response.status+'.');const type=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase(),ext=importTypes[type];if(!ext)throw Error('The link must point directly to a supported image, not a sharing page.');
  const max=512*1024*1024,length=Number(response.headers.get('content-length'));if(length>max)throw Error('This link photo exceeds the 512 MiB browser import limit. Download it and choose the file instead.');
  if(!response.body)throw Error('The image could not be read.');const reader=response.body.getReader(),chunks=[];let total=0;try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();throw Error('This link photo exceeds the 512 MiB browser import limit. Download it and choose the file instead.')}chunks.push(value)}}finally{reader.releaseLock()}
  let name='';try{name=decodeURIComponent(url.pathname.split('/').pop()||'')}catch{}name=name.replace(/[\/\\ -]/g,'_').slice(0,180);if(!name||! /\.(jpe?g|png|gif|webp|avif)$/i.test(name))name='Imported photo '+crypto.randomUUID().slice(0,8)+'.'+ext;
  return new File(chunks,name,{type});
 }
 e('photo-import-fetch').onclick=async()=>{const box=e('photo-import-links'),button=e('photo-import-fetch'),status=e('photo-import-status'),links=box.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);if(!links.length){status.textContent='Paste at least one direct image link.';return}if(links.length>20){status.textContent='Add up to 20 links at a time.';return}button.disabled=true;const failed=[];let added=0;try{for(let i=0;i<links.length;i++){status.textContent='Reading link '+(i+1)+' of '+links.length+'…';try{const file=await photoFromLink(links[i]);addRecords([{file,path:file.name}],'');added++}catch(error){failed.push({link:links[i],error:error.message})}}box.value=failed.map(x=>x.link).join('\n');status.textContent=added+' photo(s) added to the upload queue.'+(failed.length?' '+failed.length+' failed. '+failed[0].error:'')}finally{button.disabled=false}};

 e('choose-files').onclick=async()=>{if(!window.showOpenFilePicker){e('files').click();return}try{const target=view==='files'?prefix:'',handles=await window.showOpenFilePicker({multiple:true}),records=[];for(const handle of handles){const file=await handle.getFile();records.push({file,path:file.name,handle,permissionHandle:handle,permissionKey:crypto.randomUUID()})}addRecords(records,target)}catch(err){if(err.name!=='AbortError')message('Could not select files: '+err.message)}};
 e('choose-folder').onclick=async()=>{if(!window.showDirectoryPicker){e('folder-files').click();return}try{const target=view==='files'?prefix:'',handle=await window.showDirectoryPicker({mode:'read'});e('upload-selection').textContent=handle.name+' · checking folder…';const choice=await folderChoice(target,handle.name);if(!choice){renderQueue();return}startFolderScan(handle,target,choice);message('Folder selected. Reading files…')}catch(err){renderQueue();if(err.name!=='AbortError')message('Could not select folder: '+err.message)}};
 e('files').onchange=()=>addFiles(e('files'),false);e('folder-files').onchange=()=>addFiles(e('folder-files'),true);
 e('upload-clear').onclick=()=>{queue=[];for(const scan of folderScans)if(!scan.started){scan.cancelled=true;if(scan.timer)clearTimeout(scan.timer)}renderQueue()};
 // Wait and retry transient failures. Successfully completed ZIP parts are retained.
 function retryable(error){return error instanceof TypeError || error.status===408 || error.status===429 || error.status>=500}
 function waitToRetry(ms,signal){return new Promise((resolve,reject)=>{if(signal?.aborted)return reject(new DOMException('Upload stopped','AbortError'));let done=false;const finish=()=>{if(done)return;done=true;clearTimeout(timer);window.removeEventListener('online',finish);signal?.removeEventListener('abort',abort);resolve()},abort=()=>{if(done)return;done=true;clearTimeout(timer);window.removeEventListener('online',finish);reject(new DOMException('Upload stopped','AbortError'))};const timer=setTimeout(finish,ms);window.addEventListener('online',finish,{once:true});signal?.addEventListener('abort',abort,{once:true})})}
 async function retry(task,detail,description,signal){let attempt=0;for(;;){if(signal?.aborted)throw new DOMException('Upload stopped','AbortError');try{return await task()}catch(error){if(signal?.aborted)throw new DOMException('Upload stopped','AbortError');if(!retryable(error))throw error;if(attempt>=5&&(typeof navigator==='undefined'||navigator.onLine!==false)){error.message=(error.message||'Upload failed')+' (after 6 attempts)';throw error}const delay=Math.min(30000,1000*2**Math.min(attempt++,5));detail.textContent=' Connection interrupted. Waiting to resume '+description+'… Keep this page open.';await waitToRetry(delay,signal);detail.textContent=' Retrying '+description+'…'}}}
 function sendPart(blob,ticket,i,onProgress,signal){return new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('PUT','/api/large/part?index='+i);x.setRequestHeader('X-Upload-Ticket',ticket);x.setRequestHeader('Content-Type','application/octet-stream');x.upload.onprogress=event=>{if(event.lengthComputable)onProgress(event.loaded)};if(signal?.aborted){reject(new DOMException('Upload stopped','AbortError'));return}const abort=()=>x.abort();signal?.addEventListener('abort',abort,{once:true});x.onloadend=()=>signal?.removeEventListener('abort',abort);x.onabort=()=>reject(new DOMException('Upload stopped','AbortError'));x.onload=()=>{let d={};try{d=JSON.parse(x.responseText)}catch{}if(x.status<200||x.status>=300){const error=Error(d.error||'Part upload failed');error.status=x.status;reject(error)}else if(typeof d.etag==='string')resolve(d.etag);else reject(Error('Unexpected server response'))};x.onerror=()=>reject(new TypeError('Network interrupted'));x.ontimeout=()=>reject(new TypeError('Network timed out'));x.send(blob)})}
 function meter(file,row){const start=Date.now(),detail=row.querySelector('small'),bar=row.querySelector('progress');return loaded=>{const elapsed=(Date.now()-start)/1000,rate=elapsed>0?loaded/elapsed:0,remaining=rate>0?Math.ceil((file.size-loaded)/rate):0;bar.value=file.size?loaded/file.size*100:0;detail.textContent=' '+Math.round(bar.value)+'% · '+(rate?size(rate)+'/s':'Calculating speed')+' · '+(rate?'about '+(remaining>=60?Math.ceil(remaining/60)+' min':remaining+' sec')+' left':'calculating time')}}
 async function uploadZip(file,destination,row,signal,report,state,checkpoint=async()=>{}){
  if(local)throw Error('Large-file upload is available on the Cloudflare app only.');if(file.size>maxZip)throw Error('This file exceeds the current upload limit of 95,000 MiB.');
  const detail=row.querySelector('small');if(!state.start)state.start=await retry(()=>api('/api/large/init',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:destination,size:file.size,type:file.type||''}),signal}),detail,'file upload',signal);
  await checkpoint();const start=state.start;for(let i=state.etags.length;i<start.parts;i++){const offset=i*start.partSize,end=Math.min(offset+start.partSize,file.size);let etag;if(file.driveFile)etag=await retry(()=>sendDrivePart(file,start.ticket,i,signal),detail,'direct Drive transfer',signal);else{const chunk=file.slice(offset,end);etag=await retry(()=>sendPart(chunk,start.ticket,i,loaded=>report(offset+loaded),signal),detail,'part '+(i+1),signal)}state.etags.push(etag);await checkpoint();report(end)}
  detail.textContent=' Assembling file in Blomp…';await retry(()=>api('/api/large/finish',{method:'POST',headers:{'Content-Type':'application/json','X-Upload-Ticket':start.ticket},body:JSON.stringify({etags:state.etags}),signal}),detail,'file assembly',signal)
 }
 window.addEventListener('beforeunload',event=>{if(window.blompUploading){event.preventDefault();event.returnValue=''}});
 let scanGeneration=0;
 const idle=()=>new Promise(resolve=>{if('requestIdleCallback' in window)window.requestIdleCallback(resolve,{timeout:2000});else setTimeout(resolve,1000)});
 async function findDuplicates(uploaded,scanId,mergeSummary=''){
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
    const groups=new Map();for(const item of all){if(!item.name||item.name.endsWith('/')||(item.name.startsWith('.blomp-pocket-segments/')||item.name.startsWith('.blomp-pocket-data/')))continue;const tag=String(item.hash||'').replace(/^"|"$/g,'').toLowerCase(),bytes=Number(item.bytes);if(!/^[a-f0-9]{32}$/.test(tag)||!Number.isSafeInteger(bytes)||bytes<0)continue;const key=tag+':'+bytes;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item.name)}
    for(const [key,names] of groups)if(names.length>1){const tag=key.split(':')[0];for(const name of names.slice(1))matches.push({uploaded:name,existing:names[0],etag:tag,uploadedTag:tag})}
   }
   const status=e('duplicate-summary');status.classList.remove('hidden');
   status.textContent=matches.length?matches.length+(uploaded?' possible duplicate match(es) found by name and size.':' duplicate match(es) found by storage checksum.')+' No files were deleted.':uploaded?'Duplicate check complete: no matching names and sizes found.':'Scan complete: no matching storage checksums found.';
   if(mergeSummary)status.textContent=mergeSummary+' '+status.textContent;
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
     deleting=true;let stopped=false,done=0;const stop=e('stop-delete'),box=e('delete-progress'),ring=e('delete-ring'),status=e('delete-status');e('duplicate-dialog').close();e('upload-open').disabled=true;e('logout').disabled=true;ring.textContent='0%';ring.style.setProperty('--progress','0%');ring.setAttribute('aria-valuenow','0');status.textContent='Preparing to delete…';box.classList.remove('hidden');stop.disabled=false;stop.onclick=()=>{stopped=true;stop.disabled=true;status.textContent='Stopping after the current request…'};
     const removed=new Set();try{
      for(const item of chosen){if(stopped)break;status.textContent=`Deleting ${done} of ${chosen.length} selected copies…`;await post('/api/duplicates/delete',{name:item.uploaded,keep:item.existing,etag:item.etag});removed.add(item.uploaded);done++;const percent=Math.round(done/chosen.length*100);ring.textContent=percent+'%';ring.style.setProperty('--progress',percent+'%');ring.setAttribute('aria-valuenow',String(percent))}
      status.textContent=stopped?`Stopped. ${done} of ${chosen.length} copies were deleted.`:`Deleted ${done} selected copies.`;if(!stopped)box.classList.add('hidden');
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
 let session=null,restoring=false;
 async function checkpoint(s,entries,initial=false){
  if(!s.recovery)return;
  try{if(initial){await window.UploadJournal.start(s.account,s.id,entries);s.journalInitialized=true}else await window.UploadJournal.save(s.account,s.id,entries)}
  catch(err){if(s.pauseState==='running'){s.pauseState='pausing';s.pausedAt=Date.now();s.controller.abort()}e('upload-recovery-status').textContent='Could not save upload recovery. Upload paused; press Start to retry saving.';throw Error('Could not save upload recovery: '+err.message)}
 }

 async function restoreUpload(){
  const account=e('account').textContent.trim().toLowerCase();if(!account||!window.UploadJournal||session||restoring)return;restoring=true;
  try{const saved=await window.UploadJournal.load(account);if(!saved||session||!saved.entries.length)return;if(saved.entries.some(x=>!x.handle)){message('Saved upload cannot be reopened. Please select the files again.');return}
   const s=createSession();session=s;s.id=saved.id;s.account=account;s.recovery=true;s.journalInitialized=true;s.restored=true;s.pauseState='paused';s.pausedAt=Date.now();s.entries=saved.entries.map(x=>({...x,file:{name:x.name,size:x.size,lastModified:x.modified},status:x.status==='done'||x.status==='failed'?x.status:'waiting',ready:true,attempts:Math.max(1,x.attempts||0)}));
   s.next=0;s.used=new Set(s.entries.map(x=>x.destination).filter(Boolean));s.totalBytes=s.entries.reduce((n,x)=>n+x.file.size,0);s.success=s.entries.filter(x=>x.status==='done').length;s.failed=s.entries.filter(x=>x.status==='failed').length;s.errors=s.entries.filter(x=>x.status==='failed').map(x=>x.path+': '+(x.error||'Upload failed; reason was not saved.'));s.skipped=s.entries.filter(x=>x.status==='done'&&x.skipped).length;s.doneBytes=s.entries.reduce((n,x)=>n+(x.status==='done'?x.file.size:(x.zip?.start?Math.min(x.file.size,x.zip.etags.length*x.zip.start.partSize):0)),0);
   s.rateBase=s.doneBytes;for(const x of s.entries){x.loaded=x.status==='done'?x.file.size:(x.zip?.start?Math.min(x.file.size,x.zip.etags.length*x.zip.start.partSize):0);if(x.status==='done'&&x.created)s.uploaded.push({file:x.file,original:x.target+x.path,destination:x.destination,mode:x.mode,root:x.path.includes('/')?x.target+x.path.split('/')[0]+'/':null})}
   e('stop-upload').textContent='Start uploads';e('upload-recovery-status').textContent='Recovered after refresh. File access may need your permission.';schedulePending(s);updateSession(s);await resumeSession(s,false);
  }catch(err){message('Could not restore the upload: '+err.message)}finally{restoring=false}
 }
 async function reopenFiles(s,interactive=true){
  const pending=s.entries.filter(x=>x.status!=='done'&&x.status!=='failed'),completed=s.entries.filter(x=>x.status==='done'&&x.created&&x.mode==='merge'),permissions=new Set();
  for(const entry of [...pending,...completed]){const optional=entry.status==='done',h=entry.handle,permissionHandle=entry.permissionHandle||h,key=entry.permissionKey||entry.path;if(!h||!permissionHandle){if(optional)continue;throw Error('Select the original files again.')}
   try{if(!permissions.has(key)){let permission=await permissionHandle.queryPermission({mode:'read'});if(permission!=='granted'&&!optional){if(!interactive)throw Error('Press Start uploads to grant file access.');permission=await permissionHandle.requestPermission({mode:'read'})}if(permission!=='granted'){if(optional)continue;throw Error('File access was not granted.')}permissions.add(key)}
    const f=await h.getFile();if(f.size!==entry.file.size||f.lastModified!==entry.file.lastModified){if(optional)continue;throw Error('A selected file changed: '+entry.path)}entry.file=f;if(optional){const uploaded=s.uploaded.find(x=>x.destination===entry.destination);if(uploaded)uploaded.file=f}
   }catch(err){if(!optional)throw err}
  }s.restored=false
 }

 async function resumeSession(s,interactive){
  if(session!==s||s.cancelled||s.reopening)return;s.reopening=true;const toggle=e('stop-upload');toggle.disabled=true;
  try{
   if(s.restored){message('Reopening original files…');await reopenFiles(s,interactive)}
   if(session!==s||s.cancelled)return;
   if(s.recovery){await checkpoint(s,s.entries,!s.journalInitialized);for(const item of s.entries)item.ready=true;e('upload-recovery-status').textContent='Refresh recovery is enabled. File access may be requested.'}
   if(session!==s||s.cancelled)return;s.pausedMs+=Date.now()-s.pausedAt;s.pauseState='running';s.controller=new AbortController();toggle.textContent='Stop uploads';message('Uploads resumed.');updateSession(s);pump(s);
  }catch(err){if(session===s&&!s.cancelled){toggle.textContent='Start uploads';message('Cannot resume: '+err.message);e('upload-recovery-status').textContent=err.message}}
  finally{s.reopening=false;if(session===s&&!s.cancelled)toggle.disabled=false}
 }
 window.addEventListener('app-signed-in',restoreUpload);if(e('account').textContent.trim()&&typeof window.UploadJournal?.load==='function')restoreUpload();
 // A modest number of parallel requests keeps the connection busy without a bandwidth cap.
 const concurrency=12;
 function renderPending(s){
  const root=e('queue-items');root.replaceChildren();const groups=new Map(),batches=new Map();for(const entry of s.entries){const top=entry.path.split('/')[0],name=entry.path.includes('/')?entry.target+top+'/':entry.target+entry.path,batch=entry.batchId||'previous';if(!batches.has(batch))batches.set(batch,batches.size+1);const key=batch+'\u0000'+name;let group=groups.get(key);if(!group){group={name,batch:batches.get(batch),waiting:0,active:0,done:0,failed:0};groups.set(key,group)}group[entry.status||'waiting']++}
  e('queue-summary').textContent='Upload queue · '+batches.size+' upload'+(batches.size===1?'':'s');for(const g of groups.values()){const row=document.createElement('div');row.className='queue-item';row.textContent='Upload '+g.batch+' · '+g.name+' · '+g.waiting+' waiting · '+g.active+' uploading · '+g.done+' complete'+(g.failed?' · '+g.failed+' failed':'');root.append(row)}
 }
 function schedulePending(s){if(s.queueTimer)return;s.queueTimer=setTimeout(()=>{s.queueTimer=null;if(s.scanId===scanGeneration)renderPending(s)},250)}
 function showActive(s){
  const paths=[...s.activeEntries].map(entry=>entry.destination||entry.target+entry.path),first=paths.slice(0,3);e('upload-current').textContent=paths.length?'Uploading: '+first.join(' · ')+(paths.length>3?' · +'+(paths.length-3)+' more':''):'';
 }
 function updateSession(s){
  const now=Date.now(),paused=s.pauseState!=='running',elapsed=(now-s.started-s.pausedMs-(paused?now-s.pausedAt:0))/1000,rate=elapsed>0?Math.max(0,s.doneBytes-(s.rateBase||0))/elapsed:0,left=rate>0?Math.max(0,Math.ceil((s.totalBytes-s.doneBytes)/rate)):0;
  s.bar.value=s.totalBytes?Math.min(100,s.doneBytes/s.totalBytes*100):0;
  s.info.textContent=`${s.success} / ${s.entries.length} ${s.skipped?'processed':'uploaded'} · ${Math.round(s.bar.value)}% · ${paused?'Paused':rate?size(rate)+'/s':'Calculating speed'} · ${paused?'Press Start uploads to continue':rate?'about '+(left>=60?Math.ceil(left/60)+' min':left+' sec')+' left':'calculating time'}${s.skipped?' · '+s.skipped+' identical skipped':''}${s.failed?' · '+s.failed+' failed':''}`;
 }
 async function existingFile(name){const q=new URLSearchParams({recursive:'1',prefix:name,limit:'1'}),page=(await api('/api/files?'+q)).items;if(!Array.isArray(page))throw Error('Could not check the existing file.');const item=page.find(x=>x.name===name),etag=String(item?.hash||'').replace(/^"|"$/g,'');if(!item||!/^[a-f0-9]{32}$/i.test(etag))throw Error('Existing file could not be verified.');return {item,etag}}
 async function sameContent(file,name,etag,signal){
  if(local)throw Error('Safe merge comparison is available on the Cloudflare app only.');if(file.driveFile){const step=2*1024*1024;for(let start=0;;start+=step){const end=Math.min(file.size,start+step);if((await driveTransfer('/api/drive/compare',file,{name,etag,start,end},signal)).identical!==true)return false;if(end===file.size)return true}}const response=await fetch('/api/content?name='+encodeURIComponent(name),{headers:{'If-Match':'"'+etag+'"'},signal});if(!response.ok||!response.body){const err=Error('Could not compare the existing file'+(response.status?' (HTTP '+response.status+')':'')+'.');err.status=response.status;throw err}
  const reader=response.body.getReader();let offset=0,cache=null,cacheStart=0;try{for(;;){const {done,value}=await reader.read();if(done)break;if(offset+value.length>file.size){await reader.cancel();return false}let i=0;while(i<value.length){const pos=offset+i;if(!cache||pos<cacheStart||pos>=cacheStart+cache.length){cacheStart=pos;const end=Math.min(file.size,pos+(file.driveFile?4*1024*1024:value.length-i));cache=new Uint8Array(await (await readUploadBlob(file,pos,end,signal)).arrayBuffer())}const n=Math.min(value.length-i,cache.length-(pos-cacheStart));if(n<=0)throw Error('Could not compare file contents.');for(let j=0;j<n;j++)if(cache[pos-cacheStart+j]!==value[i+j]){await reader.cancel();return false}i+=n}offset+=value.length}return offset===file.size}finally{reader.releaseLock()}
 }
 async function transfer(s,entry){
  const {file,path,target}=entry,original=target+path;entry.status='active';schedulePending(s);if(!entry.destination){entry.destination=original;if(s.used.has(entry.destination))entry.destination=DuplicateCore.copyName(entry.destination,s.used);else s.used.add(entry.destination)}
  const report=value=>{value=Math.max(0,Math.min(file.size,value));s.doneBytes+=value-(entry.loaded||0);entry.loaded=value;updateSession(s)};
  const detail=document.createElement('small'),dummy={querySelector:()=>detail};
  try{
   for(let attempt=0;;attempt++){
    try{if(file.size>maxSimple){entry.zip ||= {start:null,etags:[]};await uploadZip(file,entry.destination,dummy,s.controller.signal,report,entry.zip,()=>checkpoint(s,[entry]))}else{entry.uploadId ||= crypto.randomUUID();entry.attempts ||= 0;await retry(async()=>{if(file.driveFile){await driveTransfer('/api/drive/copy',file,{name:entry.destination,type:file.type,uploadId:entry.uploadId},s.controller.signal);report(file.size)}else await upload(file,entry.destination,dummy,'',entry.uploadId,s.controller.signal,report,entry.attempts++>0)},detail,'file upload',s.controller.signal)}break}
    catch(err){
     if(err.status!==409||attempt>=100||s.controller.signal.aborted)throw err;
     if(entry.mode==='replace'){
      if(local||file.size>maxSimple)throw Error('Replacing this large file is not supported; the existing file was kept.');
      const {etag}=await existingFile(entry.destination);entry.uploadId=crypto.randomUUID();entry.attempts=0;await checkpoint(s,[entry]);
      await retry(async()=>{if(file.driveFile){await driveTransfer('/api/drive/copy',file,{name:entry.destination,type:file.type,uploadId:entry.uploadId,replace:etag},s.controller.signal);report(file.size)}else await upload(file,entry.destination,dummy,etag,entry.uploadId,s.controller.signal,report,entry.attempts++>0)},detail,'replacement upload',s.controller.signal);break;
     }
     if(entry.mode==='merge'){
      const {item,etag}=await existingFile(entry.destination);if(Number(item.bytes)===file.size&&await sameContent(file,entry.destination,etag,s.controller.signal)){report(file.size);entry.status='done';entry.skipped=true;await checkpoint(s,[entry]);s.success++;s.skipped=(s.skipped||0)+1;schedulePending(s);updateSession(s);return}
     }
     entry.destination=DuplicateCore.copyName(original,s.used);showActive(s);entry.uploadId=crypto.randomUUID();entry.attempts=0;entry.zip=null;report(0);await checkpoint(s,[entry])
    }
   }
   report(file.size);entry.status='done';entry.created=true;await checkpoint(s,[entry]);s.success++;s.uploaded.push({file,original,destination:entry.destination,mode:entry.mode,root:entry.path.includes('/')?entry.target+entry.path.split('/')[0]+'/':null});
   try{BlompPreviews.prime(file,entry.destination)}catch{}
  }catch(err){
   if(s.pauseState!=='running'&&!s.cancelled){const zip=entry.zip,confirmed=zip?.start?Math.min(file.size,zip.etags.length*zip.start.partSize):0;report(confirmed);entry.status='waiting';s.retryQueue.push(entry)}
   else if(!s.cancelled){entry.status='failed';entry.error=err.message||'Upload failed for an unknown reason.';s.failed++;s.errors.push(path+': '+entry.error);try{await checkpoint(s,[entry])}catch{}}
  }
  schedulePending(s);updateSession(s);
 }
 function renderFailures(){
  const account=e('account').textContent.trim().toLowerCase(),items=failures.filter(x=>x.account===account),box=e('upload-failures'),root=e('failed-files');box.classList.toggle('hidden',!items.length);root.replaceChildren();
  for(const item of items){const row=document.createElement('div');row.className='duplicate-row';const name=document.createElement('strong'),reason=document.createElement('small'),button=document.createElement('button');name.textContent=item.entry.target+item.entry.path;reason.textContent='Reason: '+item.entry.error;button.type='button';button.className='secondary';button.textContent='Upload anyway';button.onclick=()=>retryFailures([item]);row.append(name,reason,button);root.append(row)}
 }
 async function retryFailures(items){
  if(window.blompScanning){message('Stop the people scan before uploading.');return}
  if(session?.recovery&&items.some(x=>!x.entry.handle)){message('These files cannot be added to a recoverable upload. Finish that upload first.');return}
  try{for(const {entry} of items){if(typeof entry.file.slice==='function'||entry.file.driveFile)continue;const h=entry.handle,permissionHandle=entry.permissionHandle||h;if(!h||!permissionHandle)throw Error('Select the original file again: '+entry.path);let permission=await permissionHandle.queryPermission({mode:'read'});if(permission!=='granted')permission=await permissionHandle.requestPermission({mode:'read'});if(permission!=='granted')throw Error('File access was not granted: '+entry.path);const file=await h.getFile();if(file.size!==entry.file.size||file.lastModified!==entry.file.lastModified)throw Error('The original file changed: '+entry.path);entry.file=file}}catch(err){message('Cannot retry: '+err.message);return}
  const selected=items.map(({entry})=>({...entry,status:'waiting',error:'',ready:false,prechecked:true,loaded:entry.zip?.start?Math.min(entry.file.size,entry.zip.etags.length*entry.zip.start.partSize):0,retryFailure:true}));
  failures=failures.filter(x=>!items.includes(x));renderFailures();await startEntries(selected);
 }
 e('retry-failed').onclick=()=>retryFailures(failures.filter(x=>x.account===e('account').textContent.trim().toLowerCase()));
 async function finish(s){
  if(session!==s||s.finishing)return;s.finishing=true;session=null;if(s.recovery)try{await window.UploadJournal.clear(s.account,s.id)}catch{}window.blompUploading=false;window.dispatchEvent(new Event('blomp-upload-idle'));e('stop-upload').disabled=true;e('cancel-upload').classList.add('hidden');e('upload-recovery-status').textContent='';e('upload-current').textContent='';e('logout').disabled=false;
  for(const entry of s.entries)if(entry.status==='failed')failures.push({account:s.account,entry});renderFailures();
  updateSession(s);if(s.errors.length)s.info.textContent+=' · '+s.errors.slice(0,3).join('; ')+(s.errors.length>3?' …':'');
  const summary=`${s.success-(s.skipped||0)} of ${s.entries.length} files uploaded${s.failed?'; '+s.failed+' failed':''}${s.cancelled?' (cancelled)':''}.${s.scanErrors.length?' Some folder files could not be read: '+s.scanErrors.join('; '):''}`;
  message(summary);e('upload-complete-title').textContent=s.cancelled?'Upload cancelled':s.failed||s.scanErrors.length?'Upload finished with errors':'Upload complete';e('upload-complete-message').textContent=summary+(s.skipped?' '+s.skipped+' identical file(s) skipped.':'')+(s.failed?' See Failed files below for each reason and retry options.':'');
  e('upload-complete').showModal();
  try{await refresh();usage();if(s.success)window.dispatchEvent(new Event('blomp-upload-complete'));}finally{s.resolve()}
 }
 async function preflight(s,entries){
  const signal=s.controller.signal;
  try{
   e('upload-current').textContent='Checking for identical files before upload…';let marker='',all=[];
   do{const q=new URLSearchParams({recursive:'1',limit:'200'});if(marker)q.set('marker',marker);const page=(await retry(()=>api('/api/files?'+q,{signal}),e('upload-current'),'storage listing',signal)).items;if(!Array.isArray(page))throw Error('Could not read the storage file list.');all.push(...page);const next=page.length===200?(page.at(-1).name||page.at(-1).subdir):'';if(next&&next===marker)throw Error('Storage listing did not advance.');marker=next}while(marker&&!signal.aborted);
   if(signal.aborted)throw new DOMException('Upload stopped','AbortError');
   const sizes=DuplicateCore.index(all).sizes;let nextEntry=0,checked=0;
   async function check(){for(;;){const i=nextEntry++;if(i>=entries.length||signal.aborted)return;const entry=entries[i];try{
    let identical=false;for(const candidate of sizes.get(entry.file.size)||[]){if(signal.aborted)throw new DOMException('Upload stopped','AbortError');const tag=String(candidate.hash||'').replace(/^"|"$/g,'');if(!/^[a-f0-9]{32}$/i.test(tag))throw Error('A same-size stored file could not be verified: '+candidate.name);if(await retry(()=>sameContent(entry.file,candidate.name,tag,signal),e('upload-current'),'duplicate comparison',signal)){identical=true;break}}
    if(signal.aborted)return;entry.prechecked=true;if(identical){entry.status='done';entry.skipped=true;s.doneBytes+=entry.file.size-(entry.loaded||0);entry.loaded=entry.file.size;s.success++;s.skipped=(s.skipped||0)+1}await checkpoint(s,[entry]);
   }catch(err){if(signal.aborted||s.pauseState!=='running'||s.cancelled)return;entry.status='failed';entry.error='Identical-file check failed: '+(err.message||'Unknown error');s.failed++;s.errors.push(entry.path+': '+entry.error);try{await checkpoint(s,[entry])}catch{}}
   checked++;e('upload-current').textContent='Checking for identical files: '+checked+' / '+entries.length;updateSession(s);schedulePending(s)}}
   await Promise.all(Array.from({length:Math.min(4,entries.length)},check));
  }catch(err){if(!signal.aborted&&s.pauseState==='running'&&!s.cancelled){for(const entry of entries){if(entry.status==='done'||entry.status==='failed')continue;entry.status='failed';entry.error='Identical-file check failed: '+(err.message||'Unknown error');s.failed++;s.errors.push(entry.path+': '+entry.error);try{await checkpoint(s,[entry])}catch{}}}}
  finally{s.preflighting=false;if(session===s){e('upload-current').textContent='';schedulePending(s);updateSession(s);pump(s)}}
 }
 function pump(s){
  if(session!==s||s.preflighting)return;
  if(s.cancelled){if(s.active===0)finish(s);return}
  if(s.pauseState!=='running'){
   if(s.active===0){s.pauseState='paused';e('stop-upload').disabled=false;e('stop-upload').textContent='Start uploads';updateSession(s);message('Uploads paused. Press Start uploads to continue. Keep this page open.')}
   return;
  }
  const unchecked=s.entries.filter(x=>x.ready!==false&&x.status!=='done'&&x.status!=='failed'&&!x.prechecked);if(unchecked.length){s.preflighting=true;preflight(s,unchecked);return}
  while(s.next<s.entries.length&&s.entries[s.next].ready!==false){const entry=s.entries[s.next++];if(entry.status!=='done'&&entry.status!=='failed')s.retryQueue.push(entry)}
  while(s.active<concurrency&&s.retryQueue.length){
   const i=s.retryQueue.findIndex(x=>!s.inflightNames.has(x.target+x.path));if(i<0)break;
   const entry=s.retryQueue.splice(i,1)[0],lock=entry.target+entry.path;s.inflightNames.add(lock);s.activeEntries.add(entry);s.active++;showActive(s);
   transfer(s,entry).finally(()=>{s.inflightNames.delete(lock);s.activeEntries.delete(entry);s.active--;showActive(s);pump(s)});
  }
  if(s.active===0&&!s.retryQueue.length&&s.next===s.entries.length&&!s.pendingScans)finish(s);
 }
 function createSession(){
  const root=e('upload-list');root.replaceChildren();const row=document.createElement('div');row.className='upload-row';const info=document.createElement('small'),bar=document.createElement('progress');bar.max=100;bar.value=0;row.append(info,bar);root.append(row);
  const s={id:crypto.randomUUID(),account:e('account').textContent.trim().toLowerCase(),recovery:false,journalInitialized:false,restored:false,scanId:++scanGeneration,controller:new AbortController(),entries:[],pendingSelection:[],pendingScans:0,scanErrors:[],addChain:Promise.resolve(),retryQueue:[],inflightNames:new Set(),activeEntries:new Set(),used:new Set(),uploaded:[],errors:[],info,bar,active:0,next:0,success:0,failed:0,totalBytes:0,doneBytes:0,started:Date.now(),pausedAt:0,pausedMs:0,pauseState:'running',cancelled:false,finishing:false,preflighting:false};
  s.completion=new Promise(resolve=>{s.resolve=resolve});window.blompUploading=true;window.dispatchEvent(new Event('blomp-upload-start'));e('logout').disabled=true;e('uploads').classList.remove('hidden');e('duplicate-summary').classList.add('hidden');e('duplicate-view').classList.add('hidden');e('duplicate-delete-open').classList.add('hidden');const toggle=e('stop-upload');toggle.disabled=false;toggle.textContent='Stop uploads';e('cancel-upload').classList.remove('hidden');
  toggle.onclick=async()=>{if(session!==s||s.cancelled)return;if(s.pauseState==='running'){s.pauseState='pausing';s.pausedAt=Date.now();toggle.disabled=true;toggle.textContent='Pausing…';s.controller.abort();message('Pausing uploads…');pump(s)}else if(s.pauseState==='paused'){await resumeSession(s,true)}};
  e('cancel-upload').onclick=()=>{if(session!==s||s.cancelled||!confirm('Cancel all remaining uploads? Completed files stay in Blomp; active files may already have been saved.'))return;s.cancelled=true;for(const scan of folderScans)if(scan.session===s)scan.cancelled=true;s.controller.abort();toggle.disabled=true;e('cancel-upload').disabled=true;message('Cancelling remaining uploads…');pump(s)};e('cancel-upload').disabled=false;return s;
 }
 e('upload-start').onclick=async()=>{
  const scans=[...folderScans].filter(x=>!x.started&&!x.cancelled);if((!queue.length&&!scans.length)||window.blompScanning||window.blompMoving)return;
  for(const scan of scans)scanBatch(scan);const selected=queue;queue=[];if(!session)session=createSession();const s=session;for(const scan of scans){scan.started=true;scan.session=s;s.pendingScans++}e('upload-dialog').close();s.pendingSelection.push(...selected);const initial=s.addChain=s.addChain.then(async()=>{try{if(selected.length)await startEntries(selected,true)}finally{s.pendingSelection=s.pendingSelection.filter(x=>!selected.includes(x))}});for(const scan of scans)scan.chain=initial;if(scans.length)e('upload-recovery-status').textContent='Reading folder files. Keep this page open; unread files cannot be recovered after refresh.';await initial;if(session===s)pump(s);return s.completion;
 };
 async function startEntries(selected,early=false){
  if(!selected.length)return;
  if(!session)session=createSession();const s=session,target=view==='files'?prefix:'';
  const first=s.entries.length===0,batchId=crypto.randomUUID();for(const entry of selected){const item={...entry,target:entry.target??target,seq:s.entries.length,batchId,ready:false};if(!item.retryFailure){item.destination=item.target+item.path;if(s.used.has(item.destination)&&item.mode!=='merge'&&item.mode!=='replace')item.destination=DuplicateCore.copyName(item.destination,s.used);else s.used.add(item.destination);item.uploadId=crypto.randomUUID();item.attempts=0}else{s.used.add(item.destination);item.attempts=Math.max(1,item.attempts||0);s.doneBytes+=item.loaded||0}delete item.retryFailure;s.entries.push(item);s.totalBytes+=item.file.size}
  const added=s.entries.slice(-selected.length);if(first){s.recovery=!!(window.UploadJournal&&s.account&&added.every(x=>x.handle));if(s.recovery){try{await checkpoint(s,added,true);e('upload-recovery-status').textContent=s.pendingScans?'Reading folder files. Keep this page open; unread files cannot be recovered after refresh.':'Refresh recovery is enabled. File access may be requested.'}catch(err){message(err.message);pump(s);if(!early)return s.completion;return}}else e('upload-recovery-status').textContent='Refresh recovery is unavailable for this selection. Keep this page open.'}
  else if(s.recovery){if(added.every(x=>x.handle)){try{await checkpoint(s,added)}catch(err){message(err.message);pump(s);if(!early)return s.completion;return}}else{s.recovery=false;try{await window.UploadJournal.clear(s.account,s.id)}catch{}e('upload-recovery-status').textContent='Refresh recovery is unavailable for this selection. Keep this page open.'}}
  for(const item of added)item.ready=true;schedulePending(s);updateSession(s);if(s.pauseState==='running')pump(s);else message('Files added to the paused queue. Press Start uploads to continue.');if(!early)return s.completion;

 }
})();
