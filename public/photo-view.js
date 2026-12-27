'use strict';
(function(root){
 const norm=s=>String(s||'').normalize('NFKC').trim().toLocaleLowerCase();
 function peopleFilter(index,query,personId,only){const groups=Array.isArray(index?.groups)?index.groups:[],raw=norm(query),parts=raw?raw.split(/\s+and\s+|\s*,\s*/i).map(norm).filter(Boolean):[],byName=parts.map(part=>groups.filter(g=>norm(g.name)&&norm(g.name).includes(part))),isPerson=parts.length>0&&byName.some(x=>x.length>0);let ids=null,allowed=new Set();
  if(isPerson){for(const matches of byName)for(const g of matches)allowed.add(g.id);const sets=byName.map(matches=>new Set(matches.flatMap(g=>Object.keys(g.photos||{}))));ids=sets.length&&sets[0]?new Set([...sets[0]].filter(p=>sets.every(s=>s.has(p)))):new Set()}
  const selected=groups.find(g=>g.id===personId);if(personId){const set=new Set(Object.keys(selected?.photos||{}));ids=ids===null?set:new Set([...ids].filter(p=>set.has(p)));if(selected)allowed.add(selected.id)}
  if(only&&ids!==null){for(const g of groups)if(!allowed.has(g.id))for(const path of Object.keys(g.photos||{}))ids.delete(path)}
  return{paths:ids,filenameQuery:isPerson?'':raw,personQuery:isPerson};
 }
 function sort(items,order){const copy=items.slice(),name=x=>String(x.name||x.subdir||'').split('/').pop(),date=x=>{const n=Date.parse(x.last_modified||'');return Number.isFinite(n)?n:null},bytes=x=>x.bytes===null||x.bytes===undefined||x.bytes===''?null:Number.isFinite(Number(x.bytes))?Number(x.bytes):null;copy.sort((a,b)=>{let value=0;if(order==='name-asc')value=name(a).localeCompare(name(b),undefined,{numeric:true,sensitivity:'base'});else if(order==='name-desc')value=name(b).localeCompare(name(a),undefined,{numeric:true,sensitivity:'base'});else{const x=order.startsWith('size')?bytes(a):date(a),y=order.startsWith('size')?bytes(b):date(b);if(x===null&&y!==null)return 1;if(y===null&&x!==null)return -1;if(x!==null&&y!==null)value=(order==='oldest'||order==='size-asc')?x-y:y-x}return value||String(a.name||a.subdir||'').localeCompare(String(b.name||b.subdir||''))});return copy}
 root.PhotoView={peopleFilter,sort};
})(globalThis);
