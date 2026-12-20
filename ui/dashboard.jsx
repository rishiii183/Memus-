import React from 'react';
import {createRoot} from 'react-dom/client';
import {renderToStaticMarkup} from 'react-dom/server';
import {Layers3, LayoutDashboard, BriefcaseBusiness, Clock3, PanelLeft, Plus, Mail, ChartNoAxesColumn, CalendarDays, Send, Bookmark, Inbox} from 'lucide-react';
import {Spotlight} from './Spotlight';
const icons={layers:Layers3,dashboard:LayoutDashboard,case:BriefcaseBusiness,clock:Clock3,panel:PanelLeft,plus:Plus,mail:Mail,chart:ChartNoAxesColumn,calendar:CalendarDays,send:Send,bookmark:Bookmark,inbox:Inbox};
const markup=Object.fromEntries(Object.entries(icons).map(([name,Icon])=>[name,renderToStaticMarkup(<Icon aria-hidden="true" size={18} strokeWidth={1.65}/>)]));
function draw(){for(const el of document.querySelectorAll('[data-icon]:empty'))el.innerHTML=markup[el.dataset.icon]||''}
draw();
for(const id of ['rows','metrics'])new MutationObserver(draw).observe(document.getElementById(id),{childList:true});
createRoot(document.querySelector('#light')).render(<Spotlight className="hero-spotlight" fill="#d1b2ff"/>);
