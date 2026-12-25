'use strict';
(() => {
 const e=id=>document.getElementById(id);let queue=[];
 const maxSimple=95*1024**2,maxZip=20*1024**3;
 const local=location.hostname==='localhost'||location.hostname==='127.0.0.1';
 function renderQueue(){
  e('upload-selection').textContent=queue.length?queue.length+' file'+(queue.length===1?'':'s')+' selected. Files are uploaded one at a time.':'No files selected.';
  e('upload-start').disabled=!queue.length;
  const list=e('upload-queue');list.replaceChildren();
  for(const entry of queue.slice(0,100)){const row=document.createElement('div');row.textContent=entry.path;list.append(row)}
  if(queue.length>100){const more=document.createElement('div');more.textContent='… and '+(queue.length-100)+' more';list.append(more)}
 }
 function addFiles(input){let duplicate=0;const names=new Set(queue.map(x=>x.path));for(const file of input.files){const path=file.webkitRelativePath||file.name;if(names.has(path)){duplicate++;continue}names.add(path);queue.push({file,path})}input.value='';renderQueue();if(duplicate)e('upload-selection').textContent+=' '+duplicate+' duplicate selection(s) skipped.'}
 e('upload-open').onclick=()=>{if(window.blompScanning){message('Stop the people scan before uploading.');return}renderQueue();e('upload-dialog').showModal()};
 e('upload-close').onclick=()=>e('upload-dialog').close();
 e('choose-files').onclick=()=>e('files').click();e('choose-folder').onclick=()=>e('folder-files').click();
 e('files').onchange=()=>addFiles(e('files'));e('folder-files').onchange=()=>addFiles(e('folder-files'));
 e('upload-clear').onclick=()=>{queue=[];renderQueue()};
 function sendPart(blob,ticket,i,onProgress){return new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('PUT','/api/large/part?index='+i);x.setRequestHeader('X-Upload-Ticket',ticket);x.setRequestHeader('Content-Type','application/octet-stream');x.upload.onprogress=event=>{if(event.lengthComputable)onProgress(event.loaded)};x.onload=()=>{try{const d=JSON.parse(x.responseText);if(x.status<200||x.status>=300)reject(Error(d.error||'Part upload failed'));else resolve(d.etag)}catch{reject(Error('Unexpected server response'))}};x.onerror=()=>reject(Error('Network interrupted'));x.send(blob)})}
 async function uploadZip(file,destination,row){if(local)throw Error('Large ZIP upload is available on the Cloudflare app only.');if(file.size>maxZip)throw Error('ZIP exceeds 20 GiB.');const detail=row.querySelector('small'),progress=row.querySelector('progress');const start=await post('/api/large/init',{name:destination,size:file.size}),etags=[];for(let i=0;i<start.parts;i++){const offset=i*start.partSize,chunk=file.slice(offset,Math.min(offset+start.partSize,file.size));detail.textContent=' Uploading part '+(i+1)+' of '+start.parts;let etag;for(let attempt=0;attempt<3;attempt++){try{etag=await sendPart(chunk,start.ticket,i,loaded=>{progress.value=(offset+loaded)/file.size*100});break}catch(error){if(attempt===2)throw error}}etags.push(etag)}detail.textContent=' Assembling ZIP in Blomp…';await api('/api/large/finish',{method:'POST',headers:{'Content-Type':'application/json','X-Upload-Ticket':start.ticket},body:JSON.stringify({etags})})}
 e('upload-start').onclick=async()=>{if(!queue.length||window.blompUploading||window.blompScanning)return;const chosen=queue;queue=[];const target=view==='files'?prefix:'';window.blompUploading=true;e('upload-dialog').close();e('upload-open').disabled=true;e('logout').disabled=true;e('uploads').classList.remove('hidden');e('upload-list').replaceChildren();let success=0,failed=0;
 try{for(const {file,path} of chosen){const row=document.createElement('div');row.className='upload-row';const name=document.createElement('strong');name.textContent=path;const info=document.createElement('small');info.textContent=' Waiting';const p=document.createElement('progress');p.max=100;p.value=0;row.append(name,info,p);e('upload-list').append(row);try{if(file.size>maxSimple){if(!file.name.toLowerCase().endsWith('.zip'))throw Error('Files over 95 MiB must be ZIP archives.');await uploadZip(file,target+path,row)}else await upload(file,target+path,row);info.textContent=' Uploaded to Blomp';p.value=100;BlompPreviews.prime(file,target+path);success++}catch(err){failed++;info.textContent=' '+err.message+(file.size>maxSimple?' Uploaded parts may remain in storage.':'')}}}
 finally{window.blompUploading=false;e('upload-open').disabled=false;e('logout').disabled=false;await refresh();usage();message(`${success} of ${chosen.length} files uploaded${failed?'; '+failed+' failed.':'.'} Keep this page open during uploads. ZIP extraction is not available yet.`);if(success)window.dispatchEvent(new Event('blomp-upload-complete'))}
 };
})();
