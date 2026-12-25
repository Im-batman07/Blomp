import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.mjs';
const root='https://example.workers.dev', secret='a-random-test-secret-at-least-32-characters', env={SESSION_SECRET:secret,ASSETS:{fetch:async()=>new Response('asset')}};
function req(path,options={}) {return new Request(root+path,{...options,headers:{Origin:root,...options.headers}})}
const oldFetch=globalThis.fetch;
test('Blomp login, lists, storage, preview, upload, deletion, origin and sessions',async()=>{
 globalThis.fetch=async (target,options={})=>{assert.equal(options.redirect,'manual');const u=new URL(target),method=options.method||'GET';if(u.hostname==='authenticate.blomp.com')return Response.json({access:{token:{id:'fake-token',expires:'2099-01-01T00:00:00Z'},serviceCatalog:[{type:'object-store',endpoints:[{publicURL:'https://storage.blomp.com/v1/AUTH_test'}]}]}});if(method==='HEAD'&&u.pathname==='/v1/AUTH_test')return new Response(null,{status:403});if(method==='HEAD'&&u.pathname.endsWith('/test%40example.com'))return new Response(null,{headers:{'x-container-bytes-used':'2048'}});if(method==='HEAD')return new Response(null,{status:404});if(method==='GET'&&u.searchParams.has('format'))return Response.json([{name:'photo.jpg',bytes:23}]);if(method==='GET')return new Response('photo',{headers:{'content-type':'image/jpeg'}});if(method==='PUT')return new Response(null,{status:201});if(method==='DELETE')return new Response(null,{status:204});throw Error('Unexpected mock request');};
 try{
 let r=await worker.fetch(req('/api/session'),env);assert.equal(r.status,401);
 r=await worker.fetch(req('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'test@example.com',password:'test'})}),env);assert.equal(r.status,200);let cookie=r.headers.get('set-cookie').split(';')[0];assert(!cookie.includes('fake-token'));assert(r.headers.get('set-cookie').includes('HttpOnly'));
 r=await worker.fetch(req('/api/files',{headers:{Cookie:cookie}}),env);assert.equal((await r.json()).items[0].name,'photo.jpg');
 r=await worker.fetch(req('/api/usage',{headers:{Cookie:cookie}}),env);assert.deepEqual(await r.json(),{used:'2048',quota:null,scope:'container'});
 r=await worker.fetch(req('/api/content?name=photo.jpg',{headers:{Cookie:cookie}}),env);assert.equal(await r.text(),'photo');
 r=await worker.fetch(req('/api/upload?name=hello.txt',{method:'PUT',headers:{Cookie:cookie,'Content-Type':'text/plain'},body:'hello'}),env);assert.equal(r.status,200);
 r=await worker.fetch(req('/api/folder',{method:'POST',headers:{Cookie:cookie},body:JSON.stringify({name:'Folder/'})}),env);assert.equal(r.status,200);
 r=await worker.fetch(req('/api/delete',{method:'POST',headers:{Cookie:cookie},body:JSON.stringify({name:'photo.jpg'})}),env);assert.equal(r.status,200);
 r=await worker.fetch(req('/api/delete',{method:'POST',headers:{Cookie:cookie,Origin:'https://evil.example'},body:'{}'}),env);assert.equal(r.status,403);
 r=await worker.fetch(req('/api/session',{headers:{Cookie:cookie+'x'}}),env);assert.equal(r.status,401);
 r=await worker.fetch(req('/api/login',{method:'POST',body:'{}'}),{});assert.equal(r.status,503);
 }finally{globalThis.fetch=oldFetch}
});

test('Does not follow authentication redirects',async()=>{globalThis.fetch=async()=>new Response(null,{status:302,headers:{Location:'https://untrusted.example/'}});try{const r=await worker.fetch(req('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'test@example.com',password:'test'})}),env);assert.equal(r.status,502)}finally{globalThis.fetch=oldFetch}});
