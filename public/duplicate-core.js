'use strict';
(function(root){
 const basename=path=>path.split('/').pop().toLocaleLowerCase();
 function index(items){const names=new Map(),sizes=new Map(),paths=new Set();for(const item of items){if(!item.name||item.name.endsWith('/')||(item.name.startsWith('.blomp-pocket-segments/')||item.name.startsWith('.blomp-pocket-data/')))continue;paths.add(item.name);const name=basename(item.name),size=Number(item.bytes);if(!names.has(name))names.set(name,[]);names.get(name).push(item);if(Number.isSafeInteger(size)&&size>=0){if(!sizes.has(size))sizes.set(size,[]);sizes.get(size).push(item)}}return{names,sizes,paths}}
 function copyName(path,used){const slash=path.lastIndexOf('/'),folder=path.slice(0,slash+1),name=path.slice(slash+1),dot=name.lastIndexOf('.'),stem=dot>0?name.slice(0,dot):name,ext=dot>0?name.slice(dot):'';for(let i=1;i<100000;i++){const candidate=folder+stem+' (copy'+(i>1?' '+i:'')+')'+ext;if(!used.has(candidate)){used.add(candidate);return candidate}}throw Error('Could not create a unique copy name')}
 const api={index,basename,copyName};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DuplicateCore=api;
})(globalThis);

