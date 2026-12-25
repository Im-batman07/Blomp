'use strict';
(function(root){
 function distance(a,b){if(a.length!==b.length)return Infinity;let n=0;for(let i=0;i<a.length;i++)n+=(a[i]-b[i])**2;return Math.sqrt(n)}
 function closest(groups,desc,used,threshold=0.5){let best=null,min=threshold;for(const g of groups){if(used.has(g.id))continue;const d=distance(g.vector,desc);if(d<min){min=d;best=g}}return best}
 function searchGroups(groups,query){const parts=query?query.split(/\s+and\s+|\s*,\s*/i).map(x=>x.trim().toLowerCase()).filter(Boolean):[];return parts.map(q=>groups.filter(g=>(g.name||'').toLowerCase().includes(q)))}
 function commonPhotos(matches){if(!matches.length||matches.some(gs=>!gs.length))return [];const sets=matches.map(gs=>new Set(gs.flatMap(g=>Object.keys(g.photos))));return [...sets[0]].filter(path=>sets.every(s=>s.has(path)))}
 root.PeopleCore={distance,closest,searchGroups,commonPhotos};
})(globalThis);
