const PAGE = 60, MAX_BYTES = 95 * 1024 * 1024;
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
async function upstream(url,opts){if(!allowed(url))throw Error('Unsupported Blomp endpoint');const response=await fetch(url,{...opts,redirect:'manual'});if(response.status>=300&&response.status<400)throw Error('Unexpected redirect from Blomp');return response}
async function body(req){if(Number(req.headers.get('Content-Length'))>8192)throw Error('Request too large');const text=await req.text();if(text.length>8192)throw Error('Request too large');return JSON.parse(text)}
export default {async fetch(req,env){try{
 const url=new URL(req.url);if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(req);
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
 if(req.method==='GET'&&url.pathname==='/api/files'){
  const prefix=url.searchParams.get('prefix')||'',marker=url.searchParams.get('marker')||'';if(prefix&&!validName(prefix))return json(400,{error:'Invalid folder.'});const q=new URLSearchParams({format:'json',limit:String(PAGE)});if(prefix)q.set('prefix',prefix);if(marker)q.set('marker',marker);if(url.searchParams.get('recursive')!=='1')q.set('delimiter','/');const r=await upstream(objectURL(s)+'?'+q,{headers:auth});if(r.status===204)return json(200,{items:[]});if(!r.ok)return json(502,{error:'Could not list files from Blomp.'});return json(200,{items:await r.json()});
 }
 if(req.method==='GET'&&url.pathname==='/api/usage'){
  let r=await upstream(s.storage,{method:'HEAD',headers:auth}),used=r.ok?r.headers.get('x-account-bytes-used'):null,quota=r.ok?r.headers.get('x-account-meta-quota-bytes'):null,scope='account';if(used===null){r=await upstream(objectURL(s),{method:'HEAD',headers:auth});used=r.ok?r.headers.get('x-container-bytes-used'):null;scope='container'}if(used===null)return json(502,{error:'Blomp did not return storage usage.'});return json(200,{used,quota,scope});
 }
 if(req.method==='GET'&&url.pathname==='/api/content'){
  const n=url.searchParams.get('name');if(!validName(n)||n.endsWith('/'))return json(400,{error:'Invalid file name.'});const h=new Headers(auth);if(req.headers.has('Range'))h.set('Range',req.headers.get('Range'));const r=await upstream(objectURL(s,n),{headers:h});if(r.status!==200&&r.status!==206)return json(502,{error:'Could not open this file.'});const type=r.headers.get('content-type')||'';const safe=/^(image\/(jpeg|png|gif|webp|avif)|video\/(mp4|webm|ogg))$/i.test(type)?type:'application/octet-stream';const out=new Headers({'Content-Type':safe,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Disposition':'inline'});for(const h of ['content-length','content-range','accept-ranges'])if(r.headers.has(h))out.set(h,r.headers.get(h));return new Response(r.body,{status:r.status,headers:out});
 }
 if(req.method==='POST'&&url.pathname==='/api/folder'){
  const {name}=await body(req);if(!validName(name)||!name.endsWith('/'))return json(400,{error:'Invalid folder name.'});const r=await upstream(objectURL(s,name),{method:'PUT',headers:{...auth,'Content-Type':'application/directory','If-None-Match':'*'},body:''});if(r.status===412)return json(409,{error:'A folder with this name already exists.'});return r.ok?json(200,{ok:true}):json(502,{error:'Could not create folder.'});
 }
 if(req.method==='POST'&&url.pathname==='/api/delete'){
  const {name}=await body(req);if(!validName(name))return json(400,{error:'Invalid name.'});if(name.endsWith('/')){const q=new URLSearchParams({format:'json',prefix:name,limit:'2'});const check=await upstream(objectURL(s)+'?'+q,{headers:auth});if(!check.ok)return json(502,{error:'Could not check folder.'});const items=check.status===204?[]:await check.json();if(items.some(x=>x.name!==name))return json(409,{error:'Folder is not empty. Delete or move its contents first.'})}const r=await upstream(objectURL(s,name),{method:'DELETE',headers:auth});return r.ok?json(200,{ok:true}):json(502,{error:'Could not delete item from Blomp.'});
 }
 if(req.method==='PUT'&&url.pathname==='/api/upload'){
  const n=url.searchParams.get('name'),len=req.headers.get('content-length');if(!validName(n)||n.endsWith('/'))return json(400,{error:'Invalid file name.'});if(len!==null&&(!Number.isSafeInteger(Number(len))||Number(len)>MAX_BYTES))return json(413,{error:'Cloudflare uploads are limited to 95 MiB per file.'});const exists=await upstream(objectURL(s,n),{method:'HEAD',headers:auth});if(exists.ok)return json(409,{error:'A file with this name already exists.'});if(exists.status!==404)return json(502,{error:'Could not check whether the file already exists.'});const r=await upstream(objectURL(s,n),{method:'PUT',headers:{...auth,'Content-Type':req.headers.get('Content-Type')||'application/octet-stream','If-None-Match':'*'},body:req.body,duplex:'half'});if(r.status===412)return json(409,{error:'A file with this name already exists.'});return r.ok?json(200,{ok:true}):json(502,{error:`Blomp rejected the upload (HTTP ${r.status}).`});
 }
 return json(404,{error:'Not found.'});
 }catch(e){console.error('Request failed',e.message);return json(502,{error:'Connection failed. Please try again.'})}}
};
