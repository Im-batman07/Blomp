const PAGE = 60, MAX_BYTES = 95 * 1024 * 1024, PEOPLE_PATH = '.blomp-pocket-data/people-index-v1.json', PEOPLE_LIMIT = 20 * 1024 * 1024;
const encoder = new TextEncoder(), decoder = new TextDecoder();
const json = (status, payload, headers={}) => new Response(JSON.stringify(payload), {status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const validName = n => typeof n === 'string' && n.length > 0 && n.length <= 1000 && !n.startsWith('/') && !n.includes('\\') && !n.split('/').some(x => x === '.' || x === '..');
function allowed(url){try{const u=new URL(url);return u.protocol==='https:'&&(!u.port||u.port==='443')&&!u.username&&!u.password&&(u.hostname==='blomp.com'||u.hostname.endsWith('.blomp.com')||u.hostname==='ain.net'||u.hostname.endsWith('.ain.net'))}catch{return false}}
const objectURL = (s,n='') => s.storage+'/'+encodeURIComponent(s.email)+(n?'/'+n.split('/').map(encodeURIComponent).join('/'): '');
const to64 = a => btoa(String.fromCharCode(...a)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const from64 = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
async function key(secret){if(typeof secret!=='string'||secret.length<32)throw Error('SESSION_SECRET must be at least 32 characters.');const hash=await crypto.subtle.digest('SHA-256',encoder.encode(secret));return crypto.subtle.importKey('raw',hash,'AES-GCM',false,['encrypt','decrypt'])}
async function seal(session,secret){const iv=crypto.getRandomValues(new Uint8Array(12));const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(secret),encoder.encode(JSON.stringify(session)));return to64(iv)+'.'+to64(new Uint8Array(ciphertext))}
async function unseal(req,secret){try{const token=req.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('sid='))?.slice(4);if(!token)return null;const parts=token.split('.');if(parts.length!==2)return null;const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(parts[0])},await key(secret),from64(parts[1]));const s=JSON.parse(decoder.decode(plain));return s.expires>Date.now()&&allowed(s.storage)&&typeof s.token==='string'&&typeof s.email==='string'?s:null}catch{return null}}
const cookie=(value,maxAge)=>`sid=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
async function upstream(url,opts,timeout=true){if(!allowed(url))throw Error('Unsupported Blomp endpoint');const method=opts?.method||'GET';const limit=timeout&&(method==='GET'||method==='HEAD'||url==='https://authenticate.blomp.com/v2.0/tokens');const response=await fetch(url,{...opts,...(limit?{signal:AbortSignal.timeout(20000)}:{}),redirect:'manual'});if(response.status>=300&&response.status<400)throw Error('Unexpected redirect from Blomp');return response}
class RequestError extends Error{constructor(status,message){super(message);this.status=status}}
async function body(req,limit=8192){const size=req.headers.get('Content-Length');if(size!==null&&(!/^\d+$/.test(size)||Number(size)>limit))throw new RequestError(413,'Request too large.');if(!req.body)throw new RequestError(400,'Invalid JSON.');const reader=req.body.getReader(),chunks=[];let total=0;try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel();throw new RequestError(413,'Request too large.')}chunks.push(value)}}finally{reader.releaseLock()}const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}try{return JSON.parse(decoder.decode(bytes))}catch{throw new RequestError(400,'Invalid JSON.')}}

export default {async fetch(req,env){try{
 const url=new URL(req.url);if(!url.pathname.startsWith('/api/')){const r=await env.ASSETS.fetch(req),headers=new Headers(r.headers);headers.set('X-Content-Type-Options','nosniff');headers.set('X-Frame-Options','DENY');headers.set('Referrer-Policy','no-referrer');headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');return new Response(r.body,{status:r.status,statusText:r.statusText,headers})}
 if(req.method!=='GET'&&req.headers.get('Origin')!==url.origin)return json(403,{error:'Request origin is not allowed.'});
 if(req.method==='POST'&&url.pathname==='/api/login'){
  if(!env.SESSION_SECRET||env.SESSION_SECRET.length<32)return json(503,{error:'The site administrator must set SESSION_SECRET first.'});
  const d=await body(req);if(typeof d.email!=='string'||typeof d.password!=='string'||!d.email.trim()||!d.password)return json(400,{error:'Enter your email and password.'});
  const r=await upstream('https://authenticate.blomp.com/v2.0/tokens',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({auth:{tenantName:'storage',passwordCredentials:{username:d.email.trim(),password:d.password}}})});
  if(!r.ok)return json(401,{error:'Sign-in failed. Check your details or try again later.'});const info=await r.json(), token=info.access?.token?.id,storage=info.access?.serviceCatalog?.find(x=>x.type==='object-store')?.endpoints?.find(x=>x.publicURL)?.publicURL;
  if(!token||!allowed(storage))return json(502,{error:'Blomp returned an unsupported storage address.'});
  const expires=Math.min(Date.now()+8*3600e3,Date.parse(info.access.token.expires)||Infinity), session={token,email:d.email.trim(),storage:storage.replace(/\/$/,''),expires};
  return json(200,{ok:true},{'Set-Cookie':cookie(await seal(session,env.SESSION_SECRET),Math.max(0,Math.floor((expires-Date.now())/1000)))});
 }
 if(req.method==='POST'&&url.pathname==='/api/logout')return json(200,{ok:true},{'Set-Cookie':cookie('',0)});
 const s=await unseal(req,env.SESSION_SECRET);if(!s)return json(401,{error:'Please sign in again.'});
 const auth={'X-Auth-Token':s.token};
 if(req.method==='GET'&&url.pathname==='/api/session')return json(200,{email:s.email});
 if(url.pathname==='/api/people-index'&&req.method==='GET'){
  const r=await upstream(objectURL(s,PEOPLE_PATH),{headers:auth});if(r.status===404)return json(200,{index:null,etag:null});if(!r.ok)return json(r.status===401?401:502,{error:'Could not load the online People index.'});const etag=(r.headers.get('etag')||'').replace(/^"|"$/g,'');if(!/^[a-f0-9]{32}$/i.test(etag))return json(502,{error:'Online People index has no usable version.'});let value;try{value=await body(r,PEOPLE_LIMIT)}catch{return json(502,{error:'Online People index is invalid or too large.'})}if(!value||!Array.isArray(value.groups)||!value.scanned||typeof value.scanned!=='object'||Array.isArray(value.scanned))return json(502,{error:'Online People index is invalid.'});return json(200,{index:value,etag});
 }
 if(url.pathname==='/api/people-index'&&req.method==='PUT'){
  const data=await body(req,PEOPLE_LIMIT),value=data?.index,etag=data?.etag;if(!value||!Array.isArray(value.groups)||!value.scanned||typeof value.scanned!=='object'||Array.isArray(value.scanned)||!(etag===null||typeof etag==='string'&&/^[a-f0-9]{32}$/i.test(etag)))return json(400,{error:'Invalid People index or version.'});const condition=etag?{'If-Match':'"'+etag+'"'}:{'If-None-Match':'*'};const r=await upstream(objectURL(s,PEOPLE_PATH),{method:'PUT',headers:{...auth,'Content-Type':'application/json',...condition},body:JSON.stringify(value)});if(r.status===412||r.status===409)return json(409,{error:'The online People index changed on another device.'});if(!r.ok)return json(r.status===401?401:502,{error:'Could not save the online People index.'});const version=(r.headers.get('etag')||'').replace(/^"|"$/g,'');if(!/^[a-f0-9]{32}$/i.test(version))return json(502,{error:'People index was saved, but its version could not be confirmed.'});return json(200,{etag:version});
 }
 if(req.method==='GET'&&url.pathname==='/api/files'){
  const prefix=url.searchParams.get('prefix')||'',marker=url.searchParams.get('marker')||'';if(prefix&&!validName(prefix))return json(400,{error:'Invalid folder.'});const requested=Number(url.searchParams.get('limit'));const limit=Number.isInteger(requested)&&requested>=1?Math.min(requested,200):PAGE;const q=new URLSearchParams({format:'json',limit:String(limit)});if(prefix)q.set('prefix',prefix);if(marker)q.set('marker',marker);if(url.searchParams.get('recursive')!=='1')q.set('delimiter','/');const r=await upstream(objectURL(s)+'?'+q,{headers:auth});if(r.status===204)return json(200,{items:[]});if(!r.ok)return json(502,{error:'Could not list files from Blomp.'});return json(200,{items:await r.json()});
 }
 if(req.method==='GET'&&url.pathname==='/api/usage'){
  let r=await upstream(s.storage,{method:'HEAD',headers:auth}),used=r.ok?r.headers.get('x-account-bytes-used'):null,quota=r.ok?r.headers.get('x-account-meta-quota-bytes'):null,scope='account';if(used===null){r=await upstream(objectURL(s),{method:'HEAD',headers:auth});used=r.ok?r.headers.get('x-container-bytes-used'):null;scope='container'}if(used===null)return json(502,{error:'Blomp did not return storage usage.'});return json(200,{used,quota,scope});
 }
 if(req.method==='GET'&&url.pathname==='/api/content'){
  const n=url.searchParams.get('name');if(!validName(n)||n.endsWith('/')||n.startsWith('.blomp-pocket-data/'))return json(400,{error:'Invalid file name.'});const h=new Headers(auth);if(req.headers.has('Range'))h.set('Range',req.headers.get('Range'));if(req.headers.has('If-Match'))h.set('If-Match',req.headers.get('If-Match'));const r=await upstream(objectURL(s,n),{headers:h},false);if(r.status===412)return json(409,{error:'The file changed while comparing.'});if(r.status!==200&&r.status!==206)return json(502,{error:'Could not open this file.'});const type=r.headers.get('content-type')||'';const safe=/^(image\/(jpeg|png|gif|webp|avif)|video\/(mp4|webm|ogg))$/i.test(type)?type:'application/octet-stream';const out=new Headers({'Content-Type':safe,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Disposition':'inline'});for(const h of ['content-length','content-range','accept-ranges'])if(r.headers.has(h))out.set(h,r.headers.get(h));return new Response(r.body,{status:r.status,headers:out});
 }
 if(req.method==='POST'&&url.pathname==='/api/folder'){
  const {name}=await body(req);if(!validName(name)||(!name.endsWith('/')||name.startsWith('.blomp-pocket-data/')))return json(400,{error:'Invalid folder name.'});const r=await upstream(objectURL(s,name),{method:'PUT',headers:{...auth,'Content-Type':'application/directory','If-None-Match':'*'},body:''});if(r.status===412)return json(409,{error:'A folder with this name already exists.'});return r.ok?json(200,{ok:true}):json(502,{error:'Could not create folder.'});
 }
 if(req.method==='POST'&&url.pathname==='/api/duplicates/delete'){
  const {name,keep,etag}=await body(req);const tag=typeof etag==='string'?etag.toLowerCase():'';
  if(!validName(name)||!validName(keep)||name===keep||name.endsWith('/')||keep.endsWith('/')||(name.startsWith('.blomp-pocket-segments/')||name.startsWith('.blomp-pocket-data/'))||(keep.startsWith('.blomp-pocket-segments/')||keep.startsWith('.blomp-pocket-data/'))||!/^[a-f0-9]{32}$/.test(tag))return json(400,{error:'Invalid duplicate selection.'});
  const [candidate,retained]=await Promise.all([upstream(objectURL(s,name),{method:'HEAD',headers:auth}),upstream(objectURL(s,keep),{method:'HEAD',headers:auth})]);
  const simple=r=>r.ok&&(r.headers.get('x-static-large-object')||'').toLowerCase()!=='true'&&!r.headers.has('x-object-manifest');
  const objectTag=r=>(r.headers.get('etag')||'').replace(/^"|"$/g,'').toLowerCase();
  const n=candidate.headers.get('content-length'),k=retained.headers.get('content-length');
  if(!simple(candidate)||!simple(retained)||n===null||k===null||n!==k||objectTag(candidate)!==tag||objectTag(retained)!==tag)return json(409,{error:'The files changed or could not be verified. Nothing was deleted.'});
  const r=await upstream(objectURL(s,name),{method:'DELETE',headers:{...auth,'If-Match':'"'+tag+'"'}});
  if(r.status===412||r.status===404)return json(409,{error:'The file changed or no longer exists. Nothing was deleted.'});
  return r.ok?json(200,{ok:true}):json(502,{error:'Blomp could not delete the duplicate.'});
 }
 if(req.method==='POST'&&url.pathname==='/api/delete/check'){
  const {name}=await body(req);if(!validName(name)||name.startsWith('.blomp-pocket-segments/')||name.startsWith('.blomp-pocket-data/'))return json(400,{error:'Invalid file name.'});if(name.endsWith('/'))return json(200,{ok:true});const check=await upstream(objectURL(s,name),{method:'HEAD',headers:auth});if(!check.ok)return json(502,{error:'Could not check this item in Blomp.'});if((check.headers.get('x-static-large-object')||'').toLowerCase()==='true')return json(409,{error:'Large-file deletion is temporarily unavailable while the cleanup problem is investigated. Your file has not been deleted by this request.'});return json(200,{ok:true});
 }
 if(req.method==='POST'&&url.pathname==='/api/delete'){
  const {name}=await body(req);if(!validName(name))return json(400,{error:'Invalid name.'});if(name.startsWith('.blomp-pocket-segments/')||name.startsWith('.blomp-pocket-data/'))return json(403,{error:'Archive parts cannot be deleted here.'});if(!name.endsWith('/')){const check=await upstream(objectURL(s,name),{method:'HEAD',headers:auth});if(check.ok&&(check.headers.get('x-static-large-object')||'').toLowerCase()==='true')return json(409,{error:'Large-file deletion is temporarily unavailable while the cleanup problem is investigated. Your file has not been deleted by this request.'});if(!check.ok&&check.status!==404)return json(502,{error:'Could not check the file before deletion.'});}if(name.endsWith('/')){const q=new URLSearchParams({format:'json',prefix:name,limit:'2'});const check=await upstream(objectURL(s)+'?'+q,{headers:auth});if(!check.ok)return json(502,{error:'Could not check folder.'});const items=check.status===204?[]:await check.json();if(items.some(x=>x.name!==name))return json(409,{error:'Folder is not empty. Delete or move its contents first.'})}const r=await upstream(objectURL(s,name),{method:'DELETE',headers:auth});return r.ok?json(200,{ok:true}):json(502,{error:'Could not delete item from Blomp.'});
 }
 if(req.method==='POST'&&url.pathname==='/api/large/init'){
  const d=await body(req),name=d.name,size=d.size,partSize=Math.max(32*1024*1024,Math.ceil(size/1000)),types={mp4:'video/mp4',webm:'video/webm',ogv:'video/ogg',zip:'application/zip'},ext=typeof name==='string'?name.split('.').pop().toLowerCase():'';const contentType=typeof d.type==='string'&&d.type.length<=100&&/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(d.type)?d.type:(types[ext]||'application/octet-stream');if(!validName(name)||name.endsWith('/')||(name.startsWith('.blomp-pocket-segments/')||name.startsWith('.blomp-pocket-data/'))||!Number.isSafeInteger(size)||size<=0||partSize>MAX_BYTES)return json(400,{error:'Choose a file up to 95,000 MiB.'});const exists=await upstream(objectURL(s,name),{method:'HEAD',headers:auth});if(exists.ok)return json(409,{error:'A file with this name already exists.'});if(exists.status!==404)return json(502,{error:'Could not check the destination file.'});const id=crypto.randomUUID(),parts=Math.ceil(size/partSize);const ticket=await seal({...s,upload:{id,name,size,partSize,parts,contentType}},env.SESSION_SECRET);return json(200,{ticket,partSize,parts});
 }
 if((url.pathname==='/api/large/part'&&req.method==='PUT')||(url.pathname==='/api/large/finish'&&req.method==='POST')){
  const ticket=req.headers.get('X-Upload-Ticket');if(!ticket||ticket.length>8192)return json(400,{error:'Upload ticket missing.'});const tr=new Request(req.url,{headers:{Cookie:'sid='+ticket}});const owner=await unseal(tr,env.SESSION_SECRET);const u=owner?.upload;if(!u||owner.email!==s.email||owner.token!==s.token||!validName(u.name)||!/^[-a-f0-9]{36}$/.test(u.id))return json(401,{error:'Upload session expired. Start again.'});const segment=i=>'.blomp-pocket-segments/'+u.id+'/'+String(i).padStart(6,'0');
  if(url.pathname==='/api/large/part'){
   const i=Number(url.searchParams.get('index')),len=Number(req.headers.get('Content-Length')),expected=Math.min(u.partSize,u.size-i*u.partSize);if(!Number.isInteger(i)||i<0||i>=u.parts||len!==expected)return json(400,{error:'Invalid upload part.'});const r=await upstream(objectURL(s,segment(i)),{method:'PUT',headers:{...auth,'Content-Type':'application/octet-stream'},body:req.body,duplex:'half'});const tag=r.headers.get('etag')?.replace(/^"|"$/g,'');if(!r.ok||!tag||!/^[a-f0-9]{32}$/i.test(tag))return json(502,{error:'Blomp could not save this upload part.'});return json(200,{etag:tag});
  }
  const data=await body(req,65536);if(!Array.isArray(data.etags)||data.etags.length!==u.parts||data.etags.some(x=>typeof x!=='string'||!/^[a-f0-9]{32}$/i.test(x)))return json(400,{error:'Upload parts are incomplete.'});const exists=await upstream(objectURL(s,u.name),{method:'HEAD',headers:auth});if(exists.ok){if(exists.headers.get('x-object-meta-blomp-upload-id')===u.id&&Number(exists.headers.get('content-length'))===u.size&&(exists.headers.get('x-static-large-object')||'').toLowerCase()==='true')return json(200,{ok:true});return json(409,{error:'A file with this name already exists.'});}if(exists.status!==404)return json(502,{error:'Could not check destination file.'});const manifest=data.etags.map((etag,i)=>({path:'/'+s.email+'/'+segment(i),etag,size_bytes:Math.min(u.partSize,u.size-i*u.partSize)}));const r=await upstream(objectURL(s,u.name)+'?multipart-manifest=put',{method:'PUT',headers:{...auth,'Content-Type':u.contentType||'application/zip','If-None-Match':'*','X-Object-Meta-Blomp-Upload-Id':u.id},body:JSON.stringify(manifest)});if(r.status===412)return json(409,{error:'The destination is already occupied. Uploaded parts may remain in storage.'});if(!r.ok)return json(r.status>=400&&r.status<500?r.status:502,{error:`Blomp could not assemble the file (HTTP ${r.status}). Uploaded parts may remain in storage.`});return json(200,{ok:true});
 }
 if(req.method==='PUT'&&url.pathname==='/api/upload'){
  const n=url.searchParams.get('name'),len=req.headers.get('content-length'),replace=req.headers.get('X-Replace-ETag'),uploadId=req.headers.get('X-Upload-Id'),isRetry=req.headers.get('X-Upload-Retry')==='1';
  if(uploadId&&!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(uploadId))return json(400,{error:'Invalid upload ID.'});
  if(!validName(n)||n.endsWith('/')||(n.startsWith('.blomp-pocket-segments/')||n.startsWith('.blomp-pocket-data/')))return json(400,{error:'Invalid file name.'});
  if(len!==null&&(!Number.isSafeInteger(Number(len))||Number(len)>MAX_BYTES))return json(413,{error:'Cloudflare uploads are limited to 95 MiB per file.'});
  if(replace&&!/^[a-f0-9]{32}$/i.test(replace))return json(400,{error:'Invalid replacement version.'});
  const alreadySaved=r=>uploadId&&r.ok&&len!==null&&r.headers.get('x-object-meta-blomp-upload-id')===uploadId&&Number(r.headers.get('content-length'))===Number(len);
  if(replace||isRetry){
   const exists=await upstream(objectURL(s,n),{method:'HEAD',headers:auth});
   if(alreadySaved(exists))return json(200,{ok:true});
   if(replace){
    if(!exists.ok)return json(409,{error:'The existing file is no longer available. Check duplicates again.'});
    if((exists.headers.get('x-static-large-object')||'').toLowerCase()==='true'||exists.headers.has('x-object-manifest'))return json(409,{error:'Large-object archives cannot be replaced here safely.'});
    const current=(exists.headers.get('etag')||'').replace(/^"|"$/g,'');if(current.toLowerCase()!==replace.toLowerCase())return json(409,{error:'The existing file changed. Check duplicates again.'});
   }else{if(exists.ok)return json(409,{error:'A file with this name already exists.'});if(exists.status!==404)return json(502,{error:'Could not check whether the file already exists.'})}
  }
  const conditional=replace?{'If-Match':'"'+replace+'"'}:{'If-None-Match':'*'};
  const r=await upstream(objectURL(s,n),{method:'PUT',headers:{...auth,'Content-Type':req.headers.get('Content-Type')||'application/octet-stream',...(uploadId?{'X-Object-Meta-Blomp-Upload-Id':uploadId}:{}),...conditional},body:req.body,duplex:'half'});
  if(r.status===412){
   if(!replace&&uploadId&&len!==null){const exists=await upstream(objectURL(s,n),{method:'HEAD',headers:auth});if(alreadySaved(exists))return json(200,{ok:true});if(!exists.ok&&exists.status!==404)return json(502,{error:'Could not check the uploaded file.'})}
   return json(409,{error:'The existing file changed or the destination is already occupied.'});
  }
  return r.ok?json(200,{ok:true}):json(r.status>=400&&r.status<500?r.status:502,{error:`Blomp rejected the upload (HTTP ${r.status}).`});
 }
 return json(404,{error:'Not found.'});
 }catch(e){if(e instanceof RequestError)return json(e.status,{error:e.message});if(e?.name==='TimeoutError'||e?.name==='AbortError')return json(504,{error:'Blomp took too long to respond. Please try again.'});console.error('Blomp request failed');return json(502,{error:'Connection failed. Please try again.'})}}
};

