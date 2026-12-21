const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const day=n=>{let d=new Date();d.setDate(d.getDate()+n);return d.toLocaleDateString('en-CA')};
const nextDay=base=>{const d=new Date(Math.max(Date.parse((base||day(0))+'T12:00:00'),Date.now()));d.setDate(d.getDate()+1);return d.toLocaleDateString('en-CA')};
const STAGES=[['saved','Saved'],['in_progress','In progress'],['applied','Applied'],['interview','Interview'],['offer','Offer'],['rejected','Rejected'],['withdrawn','Withdrawn']];
const STAGE_LABEL=Object.fromEntries(STAGES);
const SUBMITTED=new Set(['applied','interview','offer','rejected','withdrawn']);
const TAB_STAGE={'Saved':'saved','In progress':'in_progress','Applied':'applied','Interview':'interview','Offer':'offer','Rejected':'rejected','Withdrawn':'withdrawn'};
let jobs=[],view='Overview',tab='All',sourceFilter='All',stageFilter='All',action,activeJob=null,toastTimer;
function toast(msg){$('#toast').textContent=msg||'';clearTimeout(toastTimer);if(msg)toastTimer=setTimeout(()=>{$('#toast').textContent=''},3500)}
async function api(path,data,method){
 const options={method:method||(data?'POST':'GET'),headers:{'Content-Type':'application/json',Authorization:'Bearer '+(sessionStorage.token||'')}};
 if(data!==undefined)options.body=JSON.stringify(data);
 const r=await fetch('/api/'+path,options);
 if(r.status===401){const t=prompt('Workspace access token');if(t){sessionStorage.token=t;return api(path,data,method)}}
 const result=await r.json();if(!r.ok)throw Error(result.error);return result
}
async function refresh(){jobs=await api('jobs');render()}
function render(){
 $('#crumb')&&($('#crumb').textContent=view);
 $('#title').textContent=view==='Overview'?'Workspace overview':view;
 $('#hero-sub').textContent=({'Overview':'Track where you applied today, resume in-progress forms, and clear due follow-ups.','Opportunities':'Every opening across Internshala, Naukri, Unstop, LinkedIn, Twitter, and Instagram.','Follow-ups':'Filter reminders by source or stage, snooze, or mark outreach sent.'})[view];
 document.querySelectorAll('[data-view]').forEach(b=>{const on=b.dataset.view===view;b.classList.toggle('active',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
 const due=j=>j.due&&j.due<=day(0);
 const appliedCount=jobs.filter(j=>SUBMITTED.has(j.stage)||j.applied).length;
 const inProgCount=jobs.filter(j=>j.stage==='in_progress').length;
 const savedCount=jobs.filter(j=>j.stage==='saved').length;
 const dueCount=jobs.filter(due).length;
 $('#metrics').innerHTML=[
  ['Applied',appliedCount,'Submitted to date','send','Submitted'],
  ['In progress',inProgCount,'Paused / handoff','progress','In progress'],
  ['Saved',savedCount,'Ready to apply','bookmark','Saved'],
  ['Follow-ups due',dueCount,'Today and overdue','clock','Due']
 ].map(([name,count,sub,icon,target])=>`<button class="metric" data-m="${target}"><span class="symbol" data-icon="${icon}"></span><label>${name}</label><b>${count}</b><small>${sub}</small></button>`).join('');
 const monday=new Date();monday.setDate(monday.getDate()-(monday.getDay()+6)%7);
 const days=Array.from({length:7},(_,i)=>{const d=new Date(monday);d.setDate(d.getDate()+i);const iso=d.toLocaleDateString('en-CA');return {label:d.toLocaleDateString('en',{weekday:'short'}),date:iso,count:jobs.filter(j=>j.applied===iso).length}});
 const peak=Math.max(1,...days.map(d=>d.count));
 const todayCount=jobs.filter(j=>j.applied===day(0)).length;
 const yesterdayCount=jobs.filter(j=>j.applied===day(-1)).length;
 $('#weekly').innerHTML='<div class="week-total"><b>'+days.reduce((sum,d)=>sum+d.count,0)+'</b> applications</div><div class="week-split"><span>Today: <strong>'+todayCount+'</strong></span><span>Yesterday: <strong>'+yesterdayCount+'</strong></span></div><div class="bars">'+days.map(d=>`<div title="${d.label}: ${d.count} applications" class="${d.date===day(0)?'current':''}"><i><b style="height:${d.count/peak*100}%"></b></i><small>${d.label.slice(0,1)}</small></div>`).join('')+'</div>';
 const upcoming=jobs.filter(j=>j.due).sort((a,b)=>a.due.localeCompare(b.due))[0];
 $('#next-up').innerHTML=upcoming?`<button class="next-job" data-id="${upcoming.id}"><strong>${esc(upcoming.company)}</strong><small>${esc(upcoming.note||upcoming.role)} · ${esc(upcoming.due)}</small></button>`:'<p>No follow-ups scheduled</p>';
 const follow=view==='Follow-ups';
 $('#listtitle').textContent=follow?'Follow-up schedule':view==='Overview'?'Application activity':'All opportunities';
 const tabList=follow?['All','Due','Upcoming']:['All','Today','Yesterday','Submitted','Saved','In progress','Applied','Interview','Offer','Rejected','Withdrawn'];
 $('#tabs').innerHTML=tabList.map(t=>`<button data-tab="${t}" class="${t===tab?'active':''}">${t}</button>`).join('');
 const pool=follow?jobs.filter(j=>j.due):jobs;
 const sources=[...new Set(pool.map(j=>j.source).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 if(sourceFilter!=='All'&&!sources.includes(sourceFilter))sourceFilter='All';
 $('#job-filters').innerHTML=`<select id="filter-source" aria-label="Filter by source"><option value="All">All sources</option>${sources.map(s=>`<option value="${esc(s)}" ${s===sourceFilter?'selected':''}>${esc(s)}</option>`).join('')}</select>`+(follow?`<select id="filter-stage" aria-label="Filter by stage"><option value="All">All stages</option>${STAGES.map(([k,l])=>`<option value="${k}" ${k===stageFilter?'selected':''}>${l}</option>`).join('')}</select>`:'');
 const q=$('#search').value.toLowerCase().trim();
 const rows=jobs.filter(j=>{
  if(follow&&!j.due)return false;
  if(tab==='Today'&&j.applied!==day(0))return false;
  if(tab==='Yesterday'&&j.applied!==day(-1))return false;
  if(tab==='Submitted'&&!(SUBMITTED.has(j.stage)||j.applied))return false;
  if(tab==='Due'&&!due(j))return false;
  if(tab==='Upcoming'&&!(j.due>day(0)))return false;
  if(TAB_STAGE[tab]&&j.stage!==TAB_STAGE[tab])return false;
  if(sourceFilter!=='All'&&j.source!==sourceFilter)return false;
  if(follow&&stageFilter!=='All'&&j.stage!==stageFilter)return false;
  return [j.company,j.role,j.source,j.via,j.recipient,j.note].some(v=>(v||'').toLowerCase().includes(q));
 });
 if(follow)rows.sort((a,b)=>a.due.localeCompare(b.due));
 const emptyFiltered=q||tab!=='All'||sourceFilter!=='All'||(follow&&stageFilter!=='All');
 if(follow){
  $('#rows').innerHTML=rows.length?'<div class="tablehead row-queue"><span>Opportunity</span><span>Stage</span><span>Source</span><span>Follow-up</span><span>Actions</span></div>'+rows.map(j=>`<div class="row row-queue"><button type="button" class="agency-lead-btn" data-id="${j.id}"><strong>${esc(j.role)}</strong><small>${esc([j.company,j.recipient].filter(Boolean).join(' · '))}</small></button><span class="badge badge-${esc(j.stage)}">${esc(STAGE_LABEL[j.stage]||j.stage)}</span><span>${esc(j.source||'—')}<small>${esc(j.via)}</small></span><span class="${j.due<day(0)?'late':''}">${esc(j.due)}<small>${esc(j.note||'Follow up')}</small></span><span class="row-actions"><button type="button" class="secondary" data-snooze="${j.id}">Snooze</button><button type="button" class="secondary" data-sent="${j.id}">Mark sent</button></span></div>`).join(''):`<div class="empty"><i data-icon="inbox"></i><h3>${emptyFiltered?'No matching follow-ups':'No follow-ups scheduled'}</h3><p>${emptyFiltered?'Try a different search or filter.':'Set a follow-up date when logging an application or editing a record.'}</p></div>`;
 }else{
  $('#rows').innerHTML='<div class="tablehead"><span>Opportunity</span><span>Source</span><span>Stage</span><span>Applied on</span></div>'+(rows.length?rows.map(j=>`<button class="row" data-id="${j.id}"><span><strong>${esc(j.role)}</strong><small>${esc(j.company)}${j.note?' · '+esc(j.note):''}</small></span><span>${esc(j.source||'—')}<small>${esc(j.via)}</small></span><span class="badge badge-${esc(j.stage)}">${esc(STAGE_LABEL[j.stage]||j.stage)}</span><span>${esc(j.applied||'—')}${j.due?`<small class="${j.due<day(0)?'late':''}">Due ${esc(j.due)}</small>`:''}</span></button>`).join(''):`<div class="empty"><i data-icon="inbox"></i><h3>${emptyFiltered?'No matching openings':'Log your first application'}</h3><p>${emptyFiltered?'Try another filter or search.':'Log an application you submitted or save an opening for later.'}</p>${!jobs.length?'<div class="empty-actions"><button class="primary" data-log>Log application</button><button class="secondary" data-new>Save opening</button></div>':''}</div>`);
 }
}
function modal(title,html,button,fn,metaHtml='',deleteHtml='',historyHtml=''){
 $('#ftitle').textContent=title;
 $('#job-meta').innerHTML=metaHtml;
 $('#fields').innerHTML=html;
 $('#error').textContent='';
 $('#submit').textContent=button;
 $('#job-delete-area').innerHTML=deleteHtml;
 $('#job-history').innerHTML=historyHtml;
 action=fn;
 if(!$('dialog').open)$('dialog').showModal();
}
function field(label,name,type='text',required=false,value='',extra=''){return `<label>${label}<input type="${type}" name="${name}" maxlength="3000" ${required?'required':''} value="${esc(value)}" ${extra}></label>`}
function stageSelect(selected){return `<label>Stage<select name="stage">${STAGES.map(([k,l])=>`<option value="${k}" ${k===selected?'selected':''}>${l}</option>`).join('')}</select></label>`}
function save(){
 activeJob=null;
 modal('Save opening',field('Listing link','url','url')+field('Company','company','text',true)+field('Role','role','text',true)+field('Found on','source','text',false,'','list="job-sources" placeholder="Internshala, LinkedIn, Instagram…"')+field('Reminder date (optional)','follow_up_on','date')+field('Next action (optional)','next_action'),'Save opening',async p=>{
  await api('saved',p);
  toast('Opening saved');
 });
}
function logApplication(){
 activeJob=null;
 const html=field('Company','company','text',true)+field('Role','role','text',true)+field('Listing link','url','url')+'<div class="lead-pair">'+field('Found on','source','text',false,'','list="job-sources" placeholder="Internshala, Naukri…"')+`<label>Stage<select name="stage"><option value="applied" selected>Applied</option><option value="in_progress">In progress</option><option value="interview">Interview</option><option value="saved">Saved</option></select></label>`+'</div><div class="lead-pair">'+field('Applied on','applied_on','date',false,day(0))+field('Applied via','via','text',false,'','list="job-via" placeholder="Portal form, Email…"')+'</div>'+field('Recipient / recruiter','to')+'<div class="lead-pair">'+field('Follow-up date','follow_up_on','date')+field('Next action','next_action','text',false,'','placeholder="Email recruiter"')+'</div><label>Note / blocker<textarea name="note" rows="2" maxlength="3000" placeholder="Optional note or where you paused…"></textarea></label>';
 modal('Log application',html,'Save application',async p=>{
  if(p.stage==='saved'){await api('saved',{company:p.company,role:p.role,url:p.url,source:p.source,follow_up_on:p.follow_up_on,next_action:p.next_action});toast('Opening saved')}
  else{await api('applications',p);toast(STAGE_LABEL[p.stage]+' logged')}
 });
}
async function details(j){
 activeJob=j;
 const events=await api('jobs/'+j.id+'/events');
 const metaHtml=`<div class="job-meta-bar"><span class="badge badge-${esc(j.stage)}">${esc(STAGE_LABEL[j.stage]||j.stage)}</span>${j.url?`<a class="job-top-link" href="${esc(j.url)}" target="_blank" rel="noopener">Open listing ↗</a>`:''}</div>`;
 const formHtml=field('Role','role','text',true,j.role)+field('Company','company','text',true,j.company)+field('Listing link','url','url',false,j.url||'')+'<div class="lead-pair">'+field('Source','source','text',false,j.source||'','list="job-sources"')+stageSelect(j.stage)+'</div><div class="lead-pair">'+field('Applied on','applied_on','date',false,j.applied||'')+field('Applied via','via','text',false,j.via||'','list="job-via"')+'</div>'+field('Recipient / recruiter','recipient','text',false,j.recipient||'')+'<div class="lead-pair">'+field('Follow-up date','follow_up_on','date',false,j.due||'')+field('Next action','next_action','text',false,j.note||'')+'</div>'+(j.due?'<div class="queue-actions"><button type="button" class="secondary" data-action="snooze">Snooze 1 day</button><button type="button" class="secondary" data-action="sent">Mark sent</button></div>':'')+'<label>Add timeline note<textarea name="note" rows="2" maxlength="3000" placeholder="Interview update, reply summary, or blocker…"></textarea></label>';
 const deleteHtml=`<div class="panel-actions"><button type="button" class="danger" data-delete-start>Delete opportunity</button></div>`;
 const historyHtml='<h3>Timeline</h3>'+(events.length?events.map(e=>`<div class="lead-event"><small>${esc(e.day)}</small><p>${esc(e.detail)}</p></div>`).join(''):'<p class="muted">No events recorded yet.</p>');
 modal(j.role,formHtml,'Save changes',async p=>{
  await api('jobs/'+j.id,p,'PATCH');
  toast('Opportunity updated');
 },metaHtml,deleteHtml,historyHtml);
}
async function quickFollowup(id,mode){
 const j=jobs.find(x=>x.id===Number(id));if(!j)return;
 if(mode==='sent'){
  await api('followups',{id:j.id,note:'Follow-up sent'});
  toast(`Marked follow-up sent for ${j.company}`);
 }else{
  const newDue=nextDay(j.due);
  await api('followups',{id:j.id,follow_up_on:newDue,next_action:j.note||'',note:'Snoozed follow-up to '+newDue});
  toast(`Snoozed ${j.company} to ${newDue}`);
 }
 await refresh();
}
$('#fields').onclick=e=>{
 const a=e.target.dataset.action;if(!a)return;
 const f=$('#form').elements;
 if(a==='sent'){
  f.follow_up_on.value='';
  f.next_action.value='';
  if(!f.note.value.includes('Follow-up sent'))f.note.value=['Follow-up sent',f.note.value].filter(Boolean).join(' · ');
 }else if(a==='snooze'){
  f.follow_up_on.value=nextDay(f.follow_up_on.value);
 }
};
$('#job-delete-area').onclick=async e=>{
 if(!activeJob)return;
 if(e.target.matches('[data-delete-start]')){
  $('#job-delete-area').innerHTML=`<div class="confirm-delete"><span>Delete <strong>${esc(activeJob.company)} · ${esc(activeJob.role)}</strong>?</span><div><button type="button" class="secondary" data-delete-cancel>Cancel</button><button type="button" class="danger-solid" data-delete-confirm>Confirm delete</button></div></div>`;
 }else if(e.target.matches('[data-delete-cancel]')){
  $('#job-delete-area').innerHTML=`<div class="panel-actions"><button type="button" class="danger" data-delete-start>Delete opportunity</button></div>`;
 }else if(e.target.matches('[data-delete-confirm]')){
  try{
   e.target.disabled=true;
   await api('jobs/'+activeJob.id,undefined,'DELETE');
   $('dialog').close();
   toast(`Deleted ${activeJob.company} · ${activeJob.role}`);
   activeJob=null;
   await refresh();
  }catch(err){$('#error').textContent=err.message;e.target.disabled=false}
 }
};
$('#form').onsubmit=async e=>{e.preventDefault();$('#submit').disabled=true;try{if(await action(Object.fromEntries(new FormData(e.target)))!==false){$('dialog').close();await refresh()}}catch(err){$('#error').textContent=err.message}finally{$('#submit').disabled=false}};
$('#close').onclick=()=>$('dialog').close();
$('#save').onclick=save;
$('#log-app').onclick=logApplication;
$('#search').oninput=render;
$('#job-filters').onchange=e=>{if(e.target.id==='filter-source')sourceFilter=e.target.value;if(e.target.id==='filter-stage')stageFilter=e.target.value;render()};
document.onclick=e=>{
 const b=e.target.closest('button');if(!b)return;const d=b.dataset;
 if(d.view){view=d.view;tab='All';sourceFilter='All';stageFilter='All';$('#search').value='';render()}
 if(d.m){view=d.m==='Due'?'Follow-ups':'Opportunities';tab=d.m;sourceFilter='All';stageFilter='All';$('#search').value='';render()}
 if(d.tab){tab=d.tab;render()}
 if(d.snooze)quickFollowup(d.snooze,'snooze').catch(err=>toast(err.message));
 if(d.sent)quickFollowup(d.sent,'sent').catch(err=>toast(err.message));
 if(d.id)details(jobs.find(j=>j.id===+d.id)).catch(e=>toast(e.message));
 if(d.new!==undefined)save();
 if(d.log!==undefined)logApplication();
};
$('#date').textContent=new Date().toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'});
refresh().then(()=>{if(location.pathname==='/save')save()}).catch(e=>toast(e.message));
