const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const stages=['Prospect','Contacted','Replied','Meeting','Proposal','Client'];
let leads=[],page='Pipeline',filter='All',current=null;
function date(offset=0){const d=new Date();d.setDate(d.getDate()+offset);return d.toLocaleDateString('en-CA')}
async function request(path='',data){
 const r=await fetch('/api/agency/leads'+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+(sessionStorage.token||''),'Content-Type':'application/json'},body:data&&JSON.stringify(data)});
 if(r.status===401){const t=prompt('Workspace access token');if(t){sessionStorage.token=t;return request(path,data)}}
 const value=await r.json();if(!r.ok)throw Error(value.error);return value
}
function choose(next){page=next;filter='All';$('#search').value='';render()}
async function refresh(){leads=await request();render()}
function render(){
 const queue=page==='Follow-ups',clients=page==='Clients';
 $('#agency-crumb').textContent=page;$('#agency-title').textContent=queue?'Follow-up queue':clients?'Client relationships':'Prospect pipeline';
 $('#agency-description').textContent=queue?'Review the next action for each relationship.':clients?'Keep client contacts, notes, and next steps together.':'Manage outreach, conversations, and client relationships.';
 document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
 const prospects=leads.filter(l=>l.stage!=='Client'),due=leads.filter(l=>l.due&&l.due<=date());
 $('#metrics').innerHTML=[['Active prospects',prospects.length,'Pipeline'],['Clients',leads.length-prospects.length,'Clients'],['Follow-ups due',due.length,'Follow-ups']].map(([label,n,target])=>`<button class="metric" data-metric="${target}"><label>${label}</label><b>${n}</b></button>`).join('');
 $('#listtitle').textContent=queue?'Scheduled follow-ups':clients?'Client directory':'All prospects';
 $('#tabs').innerHTML=(queue?['All','Due','Upcoming']:clients?[]:['All',...stages.slice(0,-1)]).map(t=>`<button class="${t===filter?'active':''}" data-filter="${t}">${t}</button>`).join('');
 const q=$('#search').value.toLowerCase().trim();
 const rows=leads.filter(l=>(queue?l.due:clients?l.stage==='Client':l.stage!=='Client')&&(filter==='All'||(queue?(filter==='Due'?l.due<=date():l.due>date()):l.stage===filter))&&[l.name,l.owner,l.channel,l.contact,l.task].some(v=>v.toLowerCase().includes(q)));
 if(queue)rows.sort((a,b)=>a.due.localeCompare(b.due));
 $('#lead-list').innerHTML=rows.length?'<div class="agency-row agency-cols"><span>Relationship</span><span>Stage</span><span>Owner</span><span>Next follow-up</span></div>'+rows.map(l=>`<button class="agency-row" data-open="${l.id}"><span><strong>${esc(l.name)}</strong><small>${esc([l.channel,l.contact].filter(Boolean).join(' · '))}</small></span><span class="badge">${l.stage}</span><span>${esc(l.owner||'Unassigned')}</span><span class="${l.due&&l.due<date()?'late':''}">${esc(l.due||'—')}<small>${esc(l.task)}</small></span></button>`).join(''):`<div class="empty"><h3>${q||filter!=='All'?'No matching records':queue?'No scheduled follow-ups':clients?'No clients yet':'Add your first prospect'}</h3><p>${q||filter!=='All'?'Try a different search or filter.':queue?'Set a follow-up date in a lead’s details.':clients?'Move a prospect to Client to see the relationship here.':'Start with a name, then add contact details and a next step.'}</p></div>`;
}
function input(label,key,type='text',required=false){return `<label>${label}<input name="${key}" type="${type}" maxlength="3000" ${required?'required':''} value="${esc(current?.[key])}"></label>`}
async function openLead(id){
 current=id?await request('/'+id):null;
 $('#lead-title').textContent=current?.name||'Add prospect';
 $('#error').textContent='';
 $('#fields').innerHTML=input('Prospect or company name','name','text',true)+input('Contact or profile link','contact')+'<div class="lead-pair">'+input('Outreach channel','channel')+input('Owner','owner')+'</div><label>Pipeline stage<select name="stage">'+stages.map(s=>`<option ${s===(current?.stage||'Prospect')?'selected':''}>${s}</option>`).join('')+'</select></label>'+input('Next action','task')+input('Follow-up date','due','date')+(current?.due?'<div class="queue-actions"><button type="button" class="secondary" data-action="snooze">Snooze one day</button><button type="button" class="secondary" data-action="sent">Mark sent</button></div>':'')+'<label>Activity note<textarea name="note" rows="2" maxlength="3000"></textarea></label>';
 $('#history').innerHTML=current?'<h3>Activity history</h3>'+current.history.map(e=>`<div class="lead-event"><small>${esc(e.day)}</small><p>${esc(e.detail)}</p></div>`).join(''):'';
 $('#submit').textContent=current?'Save changes':'Add prospect';$('dialog').showModal()
}
$('#fields').onclick=e=>{
 const a=e.target.dataset.action;if(!a)return;
 const f=$('#lead-form').elements;
 if(a==='sent'){f.due.value='';f.task.value='';f.note.value=['Follow-up sent',f.note.value].filter(Boolean).join(' · ')}
 else{const d=new Date(Math.max(Date.parse((f.due.value||date())+'T12:00:00'),Date.now()));d.setDate(d.getDate()+1);f.due.value=d.toLocaleDateString('en-CA')}
};
$('#lead-form').onsubmit=async e=>{e.preventDefault();$('#submit').disabled=true;try{await request('',{...Object.fromEntries(new FormData(e.target)),...(current?{id:current.id,version:current.version}:{})});$('dialog').close();await refresh()}catch(err){($('#lead-form').closest('dialog').open?$('#error'):$('#agency-status')).textContent=err.message}finally{$('#submit').disabled=false}};
document.onclick=e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;
 if(d.page||d.metric){choose(d.page||d.metric);if(d.metric==='Follow-ups'){filter='Due';render()}}
 if(d.filter){filter=d.filter;render()}
 if(d.open||b.id==='add-lead')openLead(d.open).catch(e=>$('#agency-status').textContent=e.message);
 if(b.id==='close')$('dialog').close()
};
$('#search').oninput=render;$('#date').textContent=new Date().toLocaleDateString(undefined,{dateStyle:'medium'});refresh().catch(e=>$('#agency-status').textContent=e.message);
