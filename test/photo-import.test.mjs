import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {File} from 'node:buffer';
const source=await readFile(new URL('../public/zip-upload.js',import.meta.url),'utf8');
const script=source.slice(source.indexOf(' const importTypes='),source.indexOf(" e('photo-import-fetch').onclick="));
function make(fetch){const c={URL,File,fetch,crypto:{randomUUID:()=> '12345678-0000-4000-8000-000000000000'}};vm.createContext(c);vm.runInContext(script+';globalThis.readPhoto=photoFromLink',c);return c.readPhoto}
test('direct image links create queued-compatible files without sending credentials',async()=>{let options;const read=make(async(url,opts)=>{options=opts;return new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'image/jpeg'}})});const file=await read('https://example.com/hello.jpg');assert.equal(file.name,'hello.jpg');assert.equal(file.size,3);assert.equal(file.type,'image/jpeg');assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error')});
test('rejects non-public links and HTML sharing pages',async()=>{let calls=0;const read=make(async()=>{calls++;return new Response('<html>album</html>',{headers:{'Content-Type':'text/html'}})});for(const link of ['http://example.com/a.jpg','https://127.0.0.1/a.jpg','https://localhost/a.jpg','https://user:pass@example.com/a.jpg'])await assert.rejects(read(link));assert.equal(calls,0);await assert.rejects(read('https://example.com/share'),/directly/)});
test('rejects oversize responses before reading and reports blocked sources',async()=>{let read=make(async()=>new Response(null,{headers:{'Content-Type':'image/png','Content-Length':String(513*1024*1024)}}));await assert.rejects(read('https://example.com/a.png'),/512 MiB/);read=make(async()=>{throw new TypeError('blocked')});await assert.rejects(read('https://example.com/a.png'),/browser access/)});
