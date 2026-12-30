'use strict';
(() => {
 const reduce = matchMedia('(prefers-reduced-motion: reduce)');
 const theme = document.getElementById('theme-toggle');
 theme.addEventListener('click', event => {
  if (reduce.matches || !document.startViewTransition || typeof theme.onclick !== 'function') return;
  event.stopImmediatePropagation();
  const rect = theme.getBoundingClientRect();
  document.documentElement.style.setProperty('--theme-x', `${rect.left + rect.width / 2}px`);
  document.documentElement.style.setProperty('--theme-y', `${rect.top + rect.height / 2}px`);
  document.startViewTransition(() => theme.onclick(event));
 }, true);
 const usage = document.getElementById('usage');
 let previous = '';
 new MutationObserver(() => {
  const next = usage.textContent;
  if (next === previous) return;
  const oldMatch = previous.match(/^(\d+(?:\.\d+)?)\s+(\S+)/), match = next.match(/^(\d+(?:\.\d+)?)\s+(\S+)/);
  previous = next;
  if (reduce.matches || !match || !usage.isConnected) return;
  const from = oldMatch && oldMatch[2] === match[2] ? Number(oldMatch[1]) : 0, to = Number(match[1]);
  const ghost = document.createElement('span'); ghost.className='motion-number'; ghost.setAttribute('aria-hidden','true');
  usage.parentNode.style.position='relative'; ghost.style.top=usage.offsetTop+'px'; ghost.style.left=usage.offsetLeft+'px'; usage.parentNode.append(ghost);
  usage.classList.add('motion-number-active'); const start=performance.now();
  function frame(now){if(!ghost.isConnected)return;const t=Math.min(1,(now-start)/400),value=from+(to-from)*(1-Math.pow(1-t,3));ghost.textContent=next.replace(match[1],value.toFixed((match[1].split('.')[1]||'').length));if(t<1)requestAnimationFrame(frame);else{ghost.remove();usage.classList.remove('motion-number-active')}}
  requestAnimationFrame(frame);
 }).observe(usage,{childList:true,characterData:true,subtree:true});
 // Decode the visual page title while keeping the accessible title unchanged.
 const title = document.getElementById('title'); let titleFrame=0;
 new MutationObserver(() => {
  const value=title.textContent;
  if(reduce.matches || !value || !title.parentNode)return;
  cancelAnimationFrame(titleFrame); title.parentNode.querySelector('.motion-decode')?.remove();
  const ghost=document.createElement('span');ghost.className='motion-decode';ghost.setAttribute('aria-hidden','true');
  title.parentNode.style.position='relative'; ghost.style.left=title.offsetLeft+'px';ghost.style.top=title.offsetTop+'px';title.parentNode.append(ghost);title.classList.add('motion-number-active');
  const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',start=performance.now();
  function frame(now){const t=Math.min(1,(now-start)/260),n=Math.floor(value.length*t);ghost.textContent=Array.from(value,(c,i)=>i<n||c===' '?c:chars[(i*7+Math.floor(now/35))%chars.length]).join('');if(t<1)titleFrame=requestAnimationFrame(frame);else{ghost.remove();title.classList.remove('motion-number-active')}}
  titleFrame=requestAnimationFrame(frame);
 }).observe(title,{childList:true,characterData:true,subtree:true});
 const notice = document.getElementById('notice');
 const stack = document.createElement('div');
 stack.className = 'motion-toasts'; stack.setAttribute('aria-hidden','true'); document.body.append(stack);
 let lastNotice = '';
 new MutationObserver(() => {
  const text = notice.textContent.trim();
  if (!text || text === lastNotice) return;
  lastNotice = text;
  const toast = document.createElement('div'); toast.className = 'motion-toast'; toast.textContent = text; stack.prepend(toast);
  while (stack.children.length > 3) stack.lastElementChild.remove();
  setTimeout(() => {toast.classList.add('leaving'); setTimeout(() => toast.remove(), 240)}, 4000);
 }).observe(notice,{childList:true,characterData:true,subtree:true});
 // Let normal vertical scrolling and all existing buttons keep working on touch devices.
 let touch = null;
 document.getElementById('grid').addEventListener('pointerdown', event => {
  const card = event.target.closest('.item');
  if (event.pointerType !== 'touch' || !card || event.target.closest('button')) return;
  touch = {card,x:event.clientX,y:event.clientY};
 });
 document.getElementById('grid').addEventListener('pointerup', event => {
  if (!touch) return; const dx = event.clientX-touch.x, dy = event.clientY-touch.y;
  if (Math.abs(dx)>55 && Math.abs(dx)>Math.abs(dy)*1.5) touch.card.classList.toggle('swipe-open',dx<0);
  touch=null;
 });
 document.getElementById('grid').addEventListener('pointercancel',()=>{touch=null});
 const complete = document.getElementById('upload-complete');
 new MutationObserver(() => {
  const title = document.getElementById('upload-complete-title');
  complete.classList.toggle('motion-success',complete.open && title.textContent === 'Upload complete');
 }).observe(complete,{attributes:true,attributeFilter:['open']});
})();
