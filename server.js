'use strict';
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {pipeline} = require('node:stream');
const PORT = Number(process.env.PORT || 3000);
const sessions = new Map();
const MAX_FILE = 5 * 1024 ** 3;
const types = {'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'};
function json(res, status, data) { res.writeHead(status, {'Content-Type':'application/json','Cache-Control':'no-store'}); res.end(JSON.stringify(data)); }
function cookie(req) { return (req.headers.cookie || '').split(';').map(x=>x.trim().split('=')).find(x=>x[0]==='sid')?.[1]; }
function session(req) { const id=cookie(req), s=sessions.get(id); if (!s || s.expires<Date.now()) {if(id) sessions.delete(id); return null;} return s; }
function allowed(url) { try { const u = new URL(url); return u.protocol==='https:' && (u.hostname==='blomp.com'||u.hostname.endsWith('.blomp.com')||u.hostname==='ain.net'||u.hostname.endsWith('.ain.net')) && !u.username && !u.password && (!u.port || u.port==='443'); } catch { return false; } }
function objectURL(s,name='') { return s.storage+'/'+encodeURIComponent(s.container)+(name ? '/'+name.split('/').map(encodeURIComponent).join('/') : ''); }
function validName(name) { return typeof name==='string' && name.length>0 && name.length<=1000 && !name.startsWith('/') && !name.includes('\\') && !name.split('/').some(x=>x==='.' || x==='..'); }
function sameOrigin(req) { const origin=req.headers.origin; if(!origin) return false; try { return new URL(origin).host===req.headers.host && (new URL(origin).protocol==='https:' || ['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname)); } catch { return false; } }
function readSmall(req) {return new Promise((resolve,reject)=>{let body=''; req.on('data',chunk=>{body+=chunk; if(body.length>8192){reject(Error('Too much data'));req.destroy();}});req.on('end',()=>{try{resolve(JSON.parse(body));}catch{reject(Error('Invalid request'));}});req.on('error',reject);});}
function request(url, options, body) { return new Promise((resolve,reject)=>{ if(!allowed(url)) return reject(Error('Unexpected Blomp server address')); const q=https.request(url,{...options,timeout:30000},resolve);q.on('timeout',()=>q.destroy(Error('Blomp timed out'))); q.on('error',reject); if(body) q.end(body); else q.end(); }); }
async function collect(stream, limit=1024*1024) {let n=0, chunks=[];for await(const c of stream){n+=c.length;if(n>limit)throw Error('Response too large');chunks.push(c);}return Buffer.concat(chunks).toString();}
http.createServer(async(req,res)=>{try {
 const url = new URL(req.url,'http://local');
 if(url.pathname.startsWith('/api/')) {
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method!=='GET'&&!sameOrigin(req))return json(res,403,{error:'Request origin is not allowed.'});
  if(req.method==='POST'&&url.pathname==='/api/login') {
   const data=await readSmall(req); if(typeof data.email!=='string'||typeof data.password!=='string'||!data.email.trim()||!data.password) return json(res,400,{error:'Enter your email and password.'});
   const payload=JSON.stringify({auth:{tenantName:'storage',passwordCredentials:{username:data.email.trim(),password:data.password}}});
   const auth=await request('https://authenticate.blomp.com/v2.0/tokens',{method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload)}},payload);
   const raw=await collect(auth); if(auth.statusCode!==200) return json(res,401,{error:'Sign-in failed. Check your details or try again later.'});
   const info=JSON.parse(raw), token=info.access?.token?.id, services=info.access?.serviceCatalog || [];
   const storage=services.find(x=>x.type==='object-store')?.endpoints?.find(x=>x.publicURL)?.publicURL;
   if(!token||!allowed(storage))return json(res,502,{error:'Blomp returned an unsupported storage address.'});
   const id=crypto.randomBytes(32).toString('hex'); const expires=Math.min(Date.now()+8*3600e3, Date.parse(info.access.token.expires)||Infinity);
   sessions.set(id,{token,storage:storage.replace(/\/$/,''),container:data.email.trim(),expires});
   res.setHeader('Set-Cookie',`sid=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${process.env.NODE_ENV==='production'?'; Secure':''}`);return json(res,200,{ok:true});
  }
  if(req.method==='POST'&&url.pathname==='/api/logout'){sessions.delete(cookie(req));res.setHeader('Set-Cookie','sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return json(res,200,{ok:true});}
  const s=session(req); if(!s)return json(res,401,{error:'Please sign in again.'});
  if(req.method==='GET'&&url.pathname==='/api/session')return json(res,200,{email:s.container});
  if(req.method==='GET'&&url.pathname==='/api/files'){
   const prefix=url.searchParams.get('prefix')||'', marker=url.searchParams.get('marker')||'';
   if(prefix && !validName(prefix))return json(res,400,{error:'Invalid folder.'});
   const requested=Number(url.searchParams.get('limit'));const limit=Number.isInteger(requested)&&requested>=1?Math.min(requested,200):60;const query=new URLSearchParams({format:'json',limit:String(limit)});if(prefix)query.set('prefix',prefix);if(marker)query.set('marker',marker);if(url.searchParams.get('recursive')!=='1')query.set('delimiter','/');
   const up=await request(objectURL(s)+'?'+query,{method:'GET',headers:{'X-Auth-Token':s.token}});if(up.statusCode===204)return json(res,200,{items:[]});
   const raw=await collect(up,5*1024*1024);if(up.statusCode!==200)return json(res,502,{error:'Could not list files from Blomp.'});return json(res,200,{items:JSON.parse(raw)});
  }
  if(req.method==='GET'&&url.pathname==='/api/usage'){
   const up=await request(s.storage,{method:'HEAD',headers:{'X-Auth-Token':s.token}});const accountOK=up.statusCode>=200&&up.statusCode<300;const accountUsed=accountOK?up.headers['x-account-bytes-used']:undefined;const accountQuota=accountOK?up.headers['x-account-meta-quota-bytes']:undefined;up.resume();
   let used=accountUsed, scope='account';if(used===undefined){const container=await request(objectURL(s),{method:'HEAD',headers:{'X-Auth-Token':s.token}});if(container.statusCode>=200&&container.statusCode<300){used=container.headers['x-container-bytes-used'];scope='container';}container.resume();}
   if(used===undefined)return json(res,502,{error:'Blomp did not return storage usage.'});return json(res,200,{used,quota:accountQuota??null,scope});
  }
  if(req.method==='GET'&&url.pathname==='/api/content'){
   const name=url.searchParams.get('name');if(!validName(name)||name.endsWith('/'))return json(res,400,{error:'Invalid file name.'});
   const headers={'X-Auth-Token':s.token};if(req.headers.range)headers.Range=req.headers.range;
   const up=await request(objectURL(s,name),{method:'GET',headers});if(up.statusCode!==200&&up.statusCode!==206){up.resume();return json(res,502,{error:'Could not open this file.'});}
   const safeType=/^(image\/(jpeg|png|gif|webp|avif)|video\/(mp4|webm|ogg))$/i.test(up.headers['content-type']||'')?up.headers['content-type']:'application/octet-stream';
   const out={'Content-Type':safeType,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Disposition':'inline'};for(const h of ['content-length','content-range','accept-ranges'])if(up.headers[h])out[h]=up.headers[h];res.writeHead(up.statusCode,out);up.pipe(res);return;
  }
  if(req.method==='POST'&&url.pathname==='/api/folder'){
   const data=await readSmall(req),name=data.name;if(!validName(name)||!name.endsWith('/'))return json(res,400,{error:'Invalid folder name.'});
   const up=await request(objectURL(s,name),{method:'PUT',headers:{'X-Auth-Token':s.token,'Content-Length':'0','Content-Type':'application/directory','If-None-Match':'*'}});up.resume();if(up.statusCode===412)return json(res,409,{error:'A folder with this name already exists.'});if(up.statusCode<200||up.statusCode>=300)return json(res,502,{error:'Could not create folder.'});return json(res,200,{ok:true});
  }
  if(req.method==='POST'&&url.pathname==='/api/delete'){
   const data=await readSmall(req), name=data.name;if(!validName(name))return json(res,400,{error:'Invalid name.'});
   if(name.endsWith('/')){const q=new URLSearchParams({format:'json',prefix:name,limit:'2'});const check=await request(objectURL(s)+'?'+q,{method:'GET',headers:{'X-Auth-Token':s.token}});const raw=await collect(check);if(check.statusCode!==200&&check.statusCode!==204)return json(res,502,{error:'Could not check folder.'});const items=raw?JSON.parse(raw):[];if(items.some(x=>x.name!==name))return json(res,409,{error:'Folder is not empty. Delete or move its contents first.'});}
   const up=await request(objectURL(s,name),{method:'DELETE',headers:{'X-Auth-Token':s.token}});up.resume();if(up.statusCode<200||up.statusCode>=300)return json(res,502,{error:'Could not delete item from Blomp.'});return json(res,200,{ok:true});
  }
  if(req.method==='PUT'&&url.pathname==='/api/upload'){
   const name=url.searchParams.get('name'); const size=Number(req.headers['content-length']);
   if(!validName(name) || name.endsWith('/'))return json(res,400,{error:'Invalid file name.'});
   if(!Number.isSafeInteger(size)||size<0||size>MAX_FILE)return json(res,400,{error:'File must be 5 GiB or smaller.'});
   const target=objectURL(s,name);
   if(!allowed(target))return json(res,502,{error:'Invalid storage address.'});
   const upstream=https.request(target,{method:'PUT',headers:{'X-Auth-Token':s.token,'Content-Length':size,'Content-Type':req.headers['content-type']||'application/octet-stream','If-None-Match':'*'},timeout:120000},async up=>{try{await collect(up,65536);if(up.statusCode>=200&&up.statusCode<300)return json(res,200,{ok:true});if(up.statusCode===412)return json(res,409,{error:'A file with this name already exists.'});return json(res,up.statusCode===401?401:502,{error:`Blomp rejected the upload (HTTP ${up.statusCode}).`});}catch{if(!res.headersSent)json(res,502,{error:'Could not read Blomp response.'});}});
   upstream.on('timeout',()=>upstream.destroy(Error('Upload timed out')));upstream.on('error',()=>{if(!res.headersSent)json(res,502,{error:'Connection to Blomp failed.'});});
   req.on('aborted',()=>upstream.destroy());pipeline(req,upstream,err=>{if(err&&!res.headersSent)json(res,502,{error:'Upload interrupted.'});});return;
  }
  return json(res,404,{error:'Not found'});
 }
 if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);return res.end();}
 const filename=url.pathname==='/'?'index.html':url.pathname.slice(1);if(!/^(?:models\/)?[\w.-]+$/.test(filename)){res.writeHead(404);return res.end();}
 const file=path.join(__dirname,'public',filename);if(!fs.existsSync(file)){res.writeHead(404);return res.end();}
 res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",'Referrer-Policy':'no-referrer','Cache-Control':'no-cache'});fs.createReadStream(file).pipe(res);
 }catch(err){console.error('Request failed:',err.message);if(!res.headersSent)json(res,500,{error:'Something went wrong. Please try again.'});else res.destroy();}
}).listen(PORT,'0.0.0.0',()=>console.log(`Blomp Pocket running on port ${PORT}`));

