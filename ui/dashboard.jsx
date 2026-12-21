import React from 'react';
import {createRoot} from 'react-dom/client';
import {renderToStaticMarkup} from 'react-dom/server';
import {Layers3, LayoutDashboard, BriefcaseBusiness, Clock3, PanelLeft, Plus, Mail, ChartNoAxesColumn, CalendarDays, Send, Bookmark, Inbox, CheckCircle2, PlayCircle, Upload, ChevronDown, Check, Users} from 'lucide-react';
import {Spotlight} from './Spotlight';
const icons={layers:Layers3,dashboard:LayoutDashboard,case:BriefcaseBusiness,clock:Clock3,panel:PanelLeft,plus:Plus,mail:Mail,chart:ChartNoAxesColumn,calendar:CalendarDays,send:Send,bookmark:Bookmark,inbox:Inbox,check:CheckCircle2,progress:PlayCircle,upload:Upload,chevron:ChevronDown,tick:Check,users:Users};
const markup=Object.fromEntries(Object.entries(icons).map(([name,Icon])=>[name,renderToStaticMarkup(<Icon aria-hidden="true" size={18} strokeWidth={1.65}/>)]));
function draw(){for(const el of document.querySelectorAll('[data-icon]:empty'))el.innerHTML=markup[el.dataset.icon]||''}
draw();
for(const id of ['rows','lead-list','metrics']){const el=document.getElementById(id);if(el)new MutationObserver(draw).observe(el,{childList:true})}
const light=document.querySelector('#light');
if(light){const fill=document.querySelector('.agency-heading')?'#9be7d8':'#d1b2ff';createRoot(light).render(<Spotlight className="hero-spotlight" fill={fill}/>)}

const ws=document.querySelector('[data-ws]');
if(ws){
 const trigger=ws.querySelector('[data-ws-trigger]');
 const menu=ws.querySelector('[data-ws-menu]');
 const items=Array.from(menu.querySelectorAll('[role="menuitem"]'));
 const setOpen=open=>{
  menu.hidden=!open;
  trigger.setAttribute('aria-expanded',String(open));
  ws.classList.toggle('is-open',open);
 };
 trigger.addEventListener('click',e=>{
  e.stopPropagation();
  setOpen(menu.hidden);
 });
 document.addEventListener('click',e=>{
  if(!menu.hidden&&!ws.contains(e.target))setOpen(false);
 });
 ws.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!menu.hidden){setOpen(false);trigger.focus();return}
  if(menu.hidden&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
   e.preventDefault();setOpen(true);(e.key==='ArrowDown'?items[0]:items[items.length-1])?.focus();return;
  }
  if(!menu.hidden&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
   e.preventDefault();
   const idx=items.indexOf(document.activeElement);
   const next=e.key==='ArrowDown'?(idx+1)%items.length:(idx-1+items.length)%items.length;
   items[next]?.focus();
  }
 });
}
