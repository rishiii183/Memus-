const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const day=n=>{let d=new Date();d.setDate(d.getDate()+n);return d.toLocaleDateString('en-CA')};
let jobs=[],view='Overview',tab='All',action;
async function api(path,data){
 const options={headers:{'Content-Type':'application/json',Authorization:'Bearer '+(sessionStorage.token||'')}};
 if(data){options.method='POST';options.body=JSON.stringify(data)}
 const r=await fetch('/api/'+path,options);
 if(r.status===401){const t=prompt('Workspace access token');if(t){sessionStorage.token=t;return api(path,data)}}
 const result=await r.json();if(!r.ok)throw Error(result.error);return result
}
async function refresh(){jobs=await api('jobs');render()}
function render(){
 $('#crumb').textContent=view;
 $('#title').textContent=view==='Overview'?'Workspace overview':view;
 $('#hero-sub').textContent=({'Overview':'Your saved openings, applications, and next steps.','Opportunities':'Every opening in your personal pipeline.','Follow-ups':'Plan your next message and keep track of replies.'})[view];
 document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
 const due=j=>j.due&&j.due<=day(0);
 $('#metrics').innerHTML=[['Applications',jobs.filter(j=>j.applied).length,'Submitted to date','↗'],['Saved openings',jobs.filter(j=>!j.applied).length,'Ready to apply','▤'],['Follow-ups due',jobs.filter(due).length,'Today and overdue','◷']].map(([name,count,sub,icon],i)=>`<button class="metric" data-m="${i}"><span class="symbol" data-icon="${['send','bookmark','clock'][i]}"></span><label>${name}</label><b>${count}</b><small>${sub}</small></button>`).join('');
 const monday=new Date();monday.setDate(monday.getDate()-(monday.getDay()+6)%7);
 const days=Array.from({length:7},(_,i)=>{const d=new Date(monday);d.setDate(d.getDate()+i);return {label:d.toLocaleDateString('en',{weekday:'short'}),date:d.toLocaleDateString('en-CA'),count:jobs.filter(j=>j.applied===d.toLocaleDateString('en-CA')).length}});
 const peak=Math.max(1,...days.map(d=>d.count));
 $('#weekly').innerHTML='<div class="week-total"><b>'+days.reduce((sum,d)=>sum+d.count,0)+'</b> applications</div><div class="bars">'+days.map(d=>`<div title="${d.label}: ${d.count} applications" class="${d.date===day(0)?'current':''}"><i><b style="height:${d.count/peak*100}%"></b></i><small>${d.label.slice(0,1)}</small></div>`).join('')+'</div>';
 const upcoming=jobs.filter(j=>j.due).sort((a,b)=>a.due.localeCompare(b.due))[0];
 $('#next-up').innerHTML=upcoming?`<button class="next-job" data-id="${upcoming.id}"><strong>${esc(upcoming.company)}</strong><small>${esc(upcoming.note||upcoming.role)} · ${esc(upcoming.due)}</small></button>`:'<p>No follow-ups scheduled</p>';
 const follow=view==='Follow-ups';
 $('#listtitle').textContent=follow?'Follow-up schedule':view==='Overview'?'Application activity':'All opportunities';
 $('#tabs').innerHTML=(follow?['All','Due','Upcoming']:['All','Saved','Applied','Today','Yesterday']).map(t=>`<button data-tab="${t}" class="${t===tab?'active':''}">${t}</button>`).join('');
 const q=$('#search').value.toLowerCase();
 const rows=jobs.filter(j=>(!follow||j.due)&&({All:true,Saved:!j.applied,Applied:j.applied,Today:j.applied===day(0),Yesterday:j.applied===day(-1),Due:due(j),Upcoming:j.due>day(0)})[tab]&&[j.company,j.role,j.source].some(v=>v?.toLowerCase().includes(q)));
 if(follow)rows.sort((a,b)=>a.due.localeCompare(b.due));
 $('#rows').innerHTML='<div class="tablehead"><span>Opportunity</span><span>Source</span><span>Stage</span><span>'+(follow?'Follow-up':'Applied on')+'</span></div>'+(rows.length?rows.map(j=>`<button class="row" data-id="${j.id}"><span><strong>${esc(j.role)}</strong><small>${esc(j.company)}</small></span><span>${esc(j.source||'—')}</span><span class="badge">${j.applied?'Applied':'Saved'}</span><span>${esc((follow?j.due:j.applied)||'—')}</span></button>`).join(''):`<div class="empty"><i data-icon="inbox"></i><h3>${follow?'No follow-ups here':jobs.length?'No matching openings':'Save your first opening'}</h3><p>${follow?'Scheduled reminders appear here.':jobs.length?'Try another filter or search.':'Keep the listing here until you’re ready to apply.'}</p>${!jobs.length&&!follow?'<button class="secondary" data-new>＋ Save opening</button>':''}</div>`);
}
function modal(title,html,button,fn){$('#ftitle').textContent=title;$('#fields').innerHTML=html;$('#error').textContent='';$('#submit').textContent=button;action=fn;if(!$('dialog').open)$('dialog').showModal()}
function field(label,name,type='text',required=false,value=''){return `<label>${label}<input type="${type}" name="${name}" ${required?'required':''} value="${esc(value)}"></label>`}
function save(){modal('Save opening',field('Listing link','url','url')+field('Company','company','text',true)+field('Role','role','text',true)+field('Found on','source'),'Save opening',p=>api('saved',p))}
async function details(j){
 const events=await api('jobs/'+j.id+'/events');
 modal(j.role,`<p>${esc(j.company)} · ${esc(j.stage)}</p>${j.url?`<a href="${esc(j.url)}" target="_blank" rel="noopener">Open listing ↗</a>`:''}<p>${esc([j.via,j.recipient].filter(Boolean).join(' · '))}</p>${j.due?`<p>Follow up on ${esc(j.due)} · ${esc(j.note||'Contact recruiter')}</p>`:''}<h3>Timeline</h3>${events.map(e=>`<p><small class="muted">${esc(e.day)}</small><br>${esc(e.detail)}</p>`).join('')}`,j.applied?'Log follow-up':'Mark as applied',()=>{
 modal(j.applied?'Log follow-up':'Mark as applied',(j.applied?field('What happened?','note','text',true):field('Applied on','applied_on','date',true,day(0))+field('Applied via','via')+field('Recipient','to'))+field('Next follow-up','follow_up_on','date')+field('Next action','next_action'),'Save update',p=>api(j.applied?'followups':'applications',{id:j.id,...p}));return false});
}
$('#form').onsubmit=async e=>{e.preventDefault();$('#submit').disabled=true;try{if(await action(Object.fromEntries(new FormData(e.target)))!==false){$('dialog').close();await refresh()}}catch(err){$('#error').textContent=err.message}finally{$('#submit').disabled=false}};
$('#close').onclick=()=>$('dialog').close();$('#save').onclick=save;$('#search').oninput=render;
document.onclick=e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;if(d.view||d.m!==undefined){view=d.view||(d.m==='2'?'Follow-ups':'Opportunities');tab=['Applied','Saved','Due'][d.m]||'All';$('#search').value='';render()}if(d.tab){tab=d.tab;render()}if(d.id)details(jobs.find(j=>j.id===+d.id)).catch(e=>alert(e.message));if(d.new!==undefined)save()};
$('#date').textContent=new Date().toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'});
refresh().then(()=>{if(location.pathname==='/save')save()}).catch(e=>$('#toast').textContent=e.message);
