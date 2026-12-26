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
test('chunked ZIP upload writes a manifest only after all verified parts',async()=>{
 let manifest;globalThis.fetch=async(target,options={})=>{const u=new URL(target),m=options.method||'GET';if(u.hostname==='authenticate.blomp.com')return Response.json({access:{token:{id:'zip-token',expires:'2099-01-01T00:00:00Z'},serviceCatalog:[{type:'object-store',endpoints:[{publicURL:'https://storage.blomp.com/v1/AUTH_test'}]}]}});if(m==='HEAD')return new Response(null,{status:404});if(m==='PUT'&&u.searchParams.get('multipart-manifest')==='put'){manifest=JSON.parse(options.body);return new Response(null,{status:201})}if(m==='PUT')return new Response(null,{status:201,headers:{etag:'"0123456789abcdef0123456789abcdef"'}});throw Error('Unexpected request')};try{let r=await worker.fetch(req('/api/login',{method:'POST',body:JSON.stringify({email:'test@example.com',password:'test'})}),env),cookie=r.headers.get('set-cookie').split(';')[0];r=await worker.fetch(req('/api/large/init',{method:'POST',headers:{Cookie:cookie},body:JSON.stringify({name:'Trip.zip',size:5})}),env);assert.equal(r.status,200);const ticket=(await r.json()).ticket;r=await worker.fetch(req('/api/large/part?index=0',{method:'PUT',headers:{Cookie:cookie,'X-Upload-Ticket':ticket,'Content-Length':'5'},body:'hello'}),env);assert.equal(r.status,200);const etag=(await r.json()).etag;r=await worker.fetch(req('/api/large/finish',{method:'POST',headers:{Cookie:cookie,'X-Upload-Ticket':ticket},body:JSON.stringify({etags:[etag]})}),env);assert.equal(r.status,200);assert.equal(manifest[0].size_bytes,5);assert.match(manifest[0].path,/^\/test@example.com\/\.blomp-pocket-segments\//);assert.equal(manifest[0].etag,etag)}finally{globalThis.fetch=oldFetch}});

test('limits streamed JSON and reports malformed input',async()=>{
 let r=await worker.fetch(req('/api/login',{method:'POST',body:'x'.repeat(8193)}),env);assert.equal(r.status,413);
 r=await worker.fetch(req('/api/login',{method:'POST',body:'{broken'}),env);assert.equal(r.status,400);assert.equal((await r.json()).error,'Invalid JSON.');
});
test('reports authentication timeouts and serves protective asset headers',async()=>{
 globalThis.fetch=async()=>{throw new DOMException('timed out','TimeoutError')};try{let r=await worker.fetch(req('/api/login',{method:'POST',body:JSON.stringify({email:'a@example.com',password:'test'})}),env);assert.equal(r.status,504);assert.match((await r.json()).error,/too long/);r=await worker.fetch(req('/'),env);assert.equal(r.headers.get('x-frame-options'),'DENY');assert.equal(r.headers.get('referrer-policy'),'no-referrer');assert.equal(r.headers.get('x-content-type-options'),'nosniff')}finally{globalThis.fetch=oldFetch}
});

test('replacement checks version and refuses large-object manifests',async()=>{
 let put,large=false,dynamic=false,version='0123456789abcdef0123456789abcdef';
 globalThis.fetch=async(target,options={})=>{const url=new URL(target),method=options.method||'GET';if(url.hostname==='authenticate.blomp.com')return Response.json({access:{token:{id:'test-token',expires:'2099-01-01T00:00:00Z'},serviceCatalog:[{type:'object-store',endpoints:[{publicURL:'https://storage.blomp.com/v1/AUTH_test'}]}]}});if(method==='HEAD')return new Response(null,{headers:{etag:'"'+version+'"',...(large?{'x-static-large-object':'True'}:{}),...(dynamic?{'x-object-manifest':'container/segments/'}:{})}});if(method==='PUT'){put=options;return new Response(null,{status:201})}throw Error('unexpected request')};
 try{let r=await worker.fetch(req('/api/login',{method:'POST',body:JSON.stringify({email:'test@example.com',password:'test'})}),env);const cookie=r.headers.get('set-cookie').split(';')[0],upload=etag=>worker.fetch(req('/api/upload?name=photo.jpg',{method:'PUT',headers:{Cookie:cookie,'X-Replace-ETag':etag,'Content-Type':'image/jpeg'},body:'new image'}),env);
 r=await upload('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');assert.equal(r.status,409);assert.equal(put,undefined);
 large=true;r=await upload(version);assert.equal(r.status,409);assert.equal(put,undefined);
 large=false;dynamic=true;r=await upload(version);assert.equal(r.status,409);assert.equal(put,undefined);dynamic=false;r=await upload(version);assert.equal(r.status,200);assert.equal(put.headers['If-Match'],'"'+version+'"');
 }finally{globalThis.fetch=oldFetch}
});
