'use strict';
(() => {
 const e=id=>document.getElementById(id),dialog=e('photo-fullscreen'),img=e('full-image'),stage=e('full-stage');let zoom=1,x=0,y=0,timer=null,drag=null;
 const apply=()=>{img.style.transform=`translate(${x}px,${y}px) scale(${zoom})`;e('full-reset').textContent=Math.round(zoom*100)+'%'};
 const setZoom=value=>{zoom=Math.max(1,Math.min(5,value));if(zoom===1)x=y=0;apply()};
 function stop(){if(timer)clearInterval(timer);timer=null;e('full-play').textContent='▶';e('full-play').setAttribute('aria-label','Play slideshow');e('full-play').title='Play slideshow'}
 function show(animate=false){img.classList.remove('slide-in');if(animate){void img.offsetWidth;img.classList.add('slide-in')}img.src='/api/content?name='+encodeURIComponent(selectedName);img.alt=selectedName.split('/').pop();e('full-name').textContent=img.alt;zoom=1;x=y=0;apply();const count=previewContext?.paths?.length||0;e('full-prev').disabled=count<2;e('full-next').disabled=count<2;e('full-play').disabled=count<2}
 function step(delta){const context=previewContext,paths=context?.paths||[];if(paths.length<2)return;let i=paths.indexOf(selectedName);if(i<0)i=0;const next=paths[(i+delta+paths.length)%paths.length];preview(next,'image',undefined,null,context);show(true)}
 e('preview-body').addEventListener('click',event=>{if(!previewContext||!(event.target instanceof HTMLImageElement||event.target instanceof HTMLCanvasElement))return;show();dialog.showModal()});
 e('full-close').onclick=()=>dialog.close();dialog.addEventListener('cancel',event=>{event.preventDefault();dialog.close()});dialog.addEventListener('close',()=>{stop();img.removeAttribute('src');drag=null});
 e('preview').addEventListener('close',()=>{if(dialog.open)dialog.close()});e('full-next').onclick=()=>step(1);e('full-prev').onclick=()=>step(-1);
 e('full-play').onclick=()=>{if(timer){stop();return}if((previewContext?.paths?.length||0)<2)return;e('full-play').textContent='❚❚';e('full-play').setAttribute('aria-label','Pause slideshow');e('full-play').title='Pause slideshow';timer=setInterval(()=>step(1),4000)};
 e('full-minus').onclick=()=>setZoom(zoom/1.25);e('full-plus').onclick=()=>setZoom(zoom*1.25);e('full-reset').onclick=()=>setZoom(1);
 stage.addEventListener('wheel',event=>{event.preventDefault();setZoom(zoom*(event.deltaY<0?1.2:1/1.2))},{passive:false});stage.addEventListener('pointerdown',event=>{if(zoom<=1)return;drag={id:event.pointerId,x:event.clientX,y:event.clientY,startX:x,startY:y};stage.setPointerCapture?.(event.pointerId)});stage.addEventListener('pointermove',event=>{if(!drag||drag.id!==event.pointerId)return;x=drag.startX+event.clientX-drag.x;y=drag.startY+event.clientY-drag.y;apply()});stage.addEventListener('pointerup',()=>{drag=null});stage.addEventListener('pointercancel',()=>{drag=null});
 dialog.addEventListener('keydown',event=>{if(event.key==='ArrowRight'){event.preventDefault();step(1)}else if(event.key==='ArrowLeft'){event.preventDefault();step(-1)}else if(event.key==='+'||event.key==='='){event.preventDefault();setZoom(zoom*1.25)}else if(event.key==='-'){event.preventDefault();setZoom(zoom/1.25)}});
})();
