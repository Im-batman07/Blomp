import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
await import('../public/zip.min.js');
test('people ZIP streams original photo bytes with folder paths',async()=>{
 const blobs=[];const stream=new WritableStream({write(chunk){blobs.push(chunk)}});const button={textContent:'Download photos as ZIP',disabled:false};const alerts=[];
 const photos={'trip/a.jpg':new Uint8Array([0,1,2,255]),'family/b.png':new Uint8Array([9,8,7])};
 const window={zip:globalThis.zip,showSaveFilePicker:true};
 const document={getElementById:()=>button,createElement:()=>({}),head:{append(s){s.onload()}}};
 const ctx={window,document,showSaveFilePicker:async()=>({createWritable:async()=>stream}),fetch:async url=>{const name=new URL('https://example.test'+url).searchParams.get('name');return new Response(photos[name],{status:photos[name]?200:404})},WritableStream,Blob,URL,alert:m=>alerts.push(m),confirm:()=>true,setTimeout};
 vm.runInNewContext(await readFile(new URL('../public/people-download.js',import.meta.url),'utf8'),ctx);
 await window.downloadPeoplePhotos(Object.keys(photos),'Mummy');assert.deepEqual(alerts,[]);const r=new zip.ZipReader(new zip.BlobReader(new Blob(blobs)));const entries=await r.getEntries();assert.deepEqual(entries.map(x=>x.filename),Object.keys(photos));for(const entry of entries){const data=await entry.getData(new zip.BlobWriter());assert.deepEqual(new Uint8Array(await data.arrayBuffer()),photos[entry.filename])}await r.close();assert.equal(button.disabled,false);
});
