const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const stages=['Prospect','Contacted','Replied','Meeting','Proposal','Client'];
const stageLookup=new Map(stages.map(s=>[s.toLowerCase(),s]));
const headerAlias={
 name:'name',company:'name',prospect:'name',lead:'name',organization:'name',brand:'name',
 contact:'contact',email:'contact',handle:'contact',profile:'contact',url:'contact',link:'contact',phone:'contact',
 channel:'channel',platform:'channel',source:'channel',
 account:'account','outreach account':'account',sender:'account',
 owner:'owner',assignee:'owner',
 stage:'stage',status:'stage',
 due:'due','follow-up':'due','follow up':'due',followup:'due','follow-up date':'due','follow up date':'due',
 task:'task','next action':'task','next step':'task',todo:'task','to-do':'task',
 note:'note',notes:'note',comment:'note',
 step:'step',sequence:'step','sequence step':'step',
 last_contact:'last_contact','last contact':'last_contact','last contacted':'last_contact',
 replied:'replied',reply:'replied'
};
const posOrder=['name','contact','channel','account','owner','stage','due','task','note'];
let leads=[],page='Pipeline',filter='All',channelFilter='All',stageFilter='All',current=null,statusTimer,parsedImport=[];
function date(offset=0){const d=new Date();d.setDate(d.getDate()+offset);return d.toLocaleDateString('en-CA')}
function nextDay(base){const d=new Date(Math.max(Date.parse((base||date())+'T12:00:00'),Date.now()));d.setDate(d.getDate()+1);return d.toLocaleDateString('en-CA')}
function showStatus(msg){$('#agency-status').textContent=msg||'';clearTimeout(statusTimer);if(msg)statusTimer=setTimeout(()=>{$('#agency-status').textContent=''},3500)}
function validDateStr(d){return /^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d}
async function request(path='',data,method){
 const r=await fetch('/api/agency/leads'+path,{method:method||(data?'POST':'GET'),headers:{Authorization:'Bearer '+(sessionStorage.token||''),'Content-Type':'application/json'},body:data!==undefined?JSON.stringify(data):undefined});
 if(r.status===401){const t=prompt('Workspace access token');if(t){sessionStorage.token=t;return request(path,data,method)}}
 const value=await r.json();if(!r.ok)throw Error(value.error);return value
}
function parseDelimited(text,delim){
 const rows=[];let row=[],cell='',inQuote=false;
 for(let i=0;i<text.length;i++){
  const ch=text[i],next=text[i+1];
  if(inQuote){
   if(ch==='"'&&next==='"'){cell+='"';i++}
   else if(ch==='"')inQuote=false;
   else cell+=ch;
  }else{
   if(ch==='"'&&!cell)inQuote=true;
   else if(ch===delim){row.push(cell.trim());cell=''}
   else if(ch==='\n'||ch==='\r'){
    if(ch==='\r'&&next==='\n')i++;
    row.push(cell.trim());cell='';
    if(row.some(Boolean))rows.push(row);
    row=[];
   }else cell+=ch;
  }
 }
 row.push(cell.trim());
 if(row.some(Boolean))rows.push(row);
 return rows;
}
function parseBulkInput(text){
 const clean=(text||'').replace(/^\uFEFF/,'').trim();
 if(!clean)return [];
 const firstLine=clean.split(/\r?\n/,1)[0]||'';
 const delim=firstLine.includes('\t')?'\t':',';
 const rawRows=parseDelimited(clean,delim);
 if(!rawRows.length)return [];
 const firstMapped=rawRows[0].map(h=>headerAlias[h.toLowerCase().trim()]||null);
 const hasHeader=firstMapped.filter(Boolean).length>=1&&firstMapped.includes('name')&&(rawRows.length>1||rawRows[0].length>1||/^(name|company|prospect|lead)$/i.test(rawRows[0][0]));
 const cols=hasHeader?firstMapped:posOrder;
 const dataRows=hasHeader?rawRows.slice(1):rawRows;
 const defaults={
  channel:$('#imp-channel').value.trim(),
  owner:$('#imp-owner').value.trim(),
  account:$('#imp-account').value.trim(),
  stage:$('#imp-stage').value||'Prospect'
 };
 const existing=new Set(leads.map(l=>(l.name||'').trim().toLowerCase()+'\0'+(l.contact||'').trim().toLowerCase()));
 const seenBatch=new Set();
 return dataRows.map((cells,idx)=>{
  const obj={};
  cols.forEach((k,i)=>{if(k)obj[k]=(cells[i]||'').trim()});
  const item={
   name:obj.name||'',
   contact:obj.contact||'',
   channel:obj.channel||defaults.channel,
   account:obj.account||defaults.account,
   owner:obj.owner||defaults.owner,
   stage:obj.stage?stageLookup.get(obj.stage.toLowerCase())||'':defaults.stage,
   due:obj.due||'',
   task:obj.task||'',
   note:obj.note||'',
   step:obj.step||'',
   last_contact:obj.last_contact||'',
   replied:obj.replied||''
  };
  let status='new',reason='';
  const key=item.name.toLowerCase()+'\0'+item.contact.toLowerCase();
  if(!item.name){status='error';reason='Missing name'}
  else if(obj.stage&&!item.stage){status='error';reason='Invalid stage "'+obj.stage+'"'}
  else if(item.due&&!validDateStr(item.due)){status='error';reason='Invalid date "'+item.due+'"'}
  else if(item.last_contact&&!validDateStr(item.last_contact)){status='error';reason='Invalid last contact "'+item.last_contact+'"'}
  else if(existing.has(key)||seenBatch.has(key)){status='dup';reason=existing.has(key)?'Already exists':'Duplicate in paste'}
  else seenBatch.add(key);
  return {rowNum:idx+(hasHeader?2:1),item,status,reason};
 });
}
function renderImportPreview(){
 parsedImport=parseBulkInput($('#import-text').value);
 $('#import-error').textContent='';
 const ready=parsedImport.filter(r=>r.status==='new');
 const dups=parsedImport.filter(r=>r.status==='dup');
 const errs=parsedImport.filter(r=>r.status==='error');
 const btn=$('#import-submit');
 btn.textContent=ready.length?`Import ${ready.length} prospect${ready.length===1?'':'s'}`:'Import prospects';
 btn.disabled=!ready.length;
 if(!parsedImport.length){$('#import-preview').innerHTML='';return}
 const previewRows=parsedImport.slice(0,12).map(r=>`<div class="imp-row imp-${r.status}"><span><strong>${esc(r.item.name||'—')}</strong><small>${esc([r.item.contact,r.item.channel,r.item.stage].filter(Boolean).join(' · '))}</small></span><span class="badge ${r.status==='error'?'badge-rejected':r.status==='dup'?'badge-withdrawn':'badge-saved'}">${r.status==='new'?'Ready':esc(r.reason)}</span></div>`).join('');
 const extra=parsedImport.length>12?`<p class="muted imp-more">+${parsedImport.length-12} more rows</p>`:'';
 $('#import-preview').innerHTML=`<div class="imp-summary"><strong>${ready.length} ready</strong><span>${dups.length} duplicate${dups.length===1?'':'s'}</span><span>${errs.length} invalid</span></div><div class="imp-list">${previewRows}</div>${extra}`;
}
function openImportModal(){
 $('#import-error').textContent='';
 $('#import-file').value='';
 renderImportPreview();
 $('#import-dialog').showModal();
}
function choose(next){page=next;filter='All';channelFilter='All';stageFilter='All';$('#search').value='';render()}
async function refresh(){leads=await request();render()}
function render(){
 const queue=page==='Follow-ups',clients=page==='Clients';
 $('#agency-crumb')&&($('#agency-crumb').textContent=page);$('#agency-title').textContent=queue?'Follow-up queue':clients?'Client relationships':'Prospect pipeline';
 $('#agency-description').textContent=queue?'Filter by channel or stage, snooze reminders, or mark outreach sent.':clients?'Keep client contacts, outreach history, and next steps together.':'Manage outreach, conversations, and client relationships.';
 document.querySelectorAll('[data-page]').forEach(b=>{const on=b.dataset.page===page;b.classList.toggle('active',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
 const prospects=leads.filter(l=>l.stage!=='Client'),due=leads.filter(l=>l.due&&l.due<=date());
 $('#metrics').innerHTML=[['Active prospects',prospects.length,'In active pipeline','Pipeline','send'],['Clients',leads.length-prospects.length,'Won relationships','Clients','bookmark'],['Follow-ups due',due.length,'Today and overdue','Follow-ups','clock']].map(([label,n,sub,target,icon])=>`<button class="metric" data-metric="${target}"><span class="symbol" data-icon="${icon}"></span><label>${label}</label><b>${n}</b><small>${sub}</small></button>`).join('');
 $('#listtitle').textContent=queue?'Scheduled follow-ups':clients?'Client directory':'All prospects';
 $('#tabs').innerHTML=(queue?['All','Due','Upcoming']:clients?[]:['All',...stages.slice(0,-1)]).map(t=>`<button class="${t===filter?'active':''}" data-filter="${t}">${t}</button>`).join('');
 if(queue){
  const channels=[...new Set(leads.filter(l=>l.due).map(l=>l.channel).filter(Boolean))].sort();
  if(channelFilter!=='All'&&!channels.includes(channelFilter))channelFilter='All';
  $('#queue-filters').innerHTML=`<select id="filter-channel" aria-label="Filter by channel"><option value="All">All channels</option>${channels.map(c=>`<option ${c===channelFilter?'selected':''}>${esc(c)}</option>`).join('')}</select><select id="filter-stage" aria-label="Filter by stage"><option value="All">All stages</option>${stages.map(s=>`<option ${s===stageFilter?'selected':''}>${s}</option>`).join('')}</select>`;
 }else{$('#queue-filters').innerHTML=''}
 const q=$('#search').value.toLowerCase().trim();
 const rows=leads.filter(l=>(queue?l.due:clients?l.stage==='Client':l.stage!=='Client')&&(filter==='All'||(queue?(filter==='Due'?l.due<=date():l.due>date()):l.stage===filter))&&(!queue||(channelFilter==='All'||l.channel===channelFilter)&&(stageFilter==='All'||l.stage===stageFilter))&&[l.name,l.owner,l.channel,l.contact,l.account,l.step,l.task].some(v=>(v||'').toLowerCase().includes(q)));
 if(queue)rows.sort((a,b)=>a.due.localeCompare(b.due));
 $('#lead-list').innerHTML=rows.length?(queue?'<div class="agency-row agency-cols agency-queue"><span>Relationship</span><span>Stage</span><span>Channel</span><span>Next follow-up</span><span>Actions</span></div>'+rows.map(l=>`<div class="agency-row agency-queue"><button type="button" class="agency-lead-btn" data-open="${l.id}"><strong>${esc(l.name)}</strong><small>${esc([l.contact,l.owner,l.replied==='Yes'?'Replied':'No reply'].filter(Boolean).join(' · '))}</small></button><span class="badge">${l.stage}</span><span>${esc(l.channel||'—')}<small>${esc(l.account||l.step)}</small></span><span class="${l.due<date()?'late':''}">${esc(l.due)}<small>${esc(l.task||'Follow up')}</small></span><span class="row-actions"><button type="button" class="secondary" data-snooze="${l.id}">Snooze</button><button type="button" class="secondary" data-sent="${l.id}">Mark sent</button></span></div>`).join(''):'<div class="agency-row agency-cols"><span>Relationship</span><span>Stage</span><span>Owner</span><span>Next follow-up</span></div>'+rows.map(l=>`<button class="agency-row" data-open="${l.id}"><span><strong>${esc(l.name)}</strong><small>${esc([l.channel,l.contact,l.replied==='Yes'?'Replied':''].filter(Boolean).join(' · '))}</small></span><span class="badge">${l.stage}</span><span>${esc(l.owner||'Unassigned')}<small>${esc(l.account)}</small></span><span class="${l.due&&l.due<date()?'late':''}">${esc(l.due||'—')}<small>${esc(l.task||l.step)}</small></span></button>`).join('')):`<div class="empty"><i data-icon="inbox"></i><h3>${q||filter!=='All'||channelFilter!=='All'||stageFilter!=='All'?'No matching records':queue?'No scheduled follow-ups':clients?'No clients yet':'Add your first prospect'}</h3><p>${q||filter!=='All'||channelFilter!=='All'||stageFilter!=='All'?'Try a different search or filter.':queue?'Set a follow-up date in a lead’s details.':clients?'Move a prospect to Client to see the relationship here.':'Start with a name, or use Bulk import to paste a list or CSV.'}</p></div>`;
}
function input(label,key,type='text',required=false){return `<label>${label}<input name="${key}" type="${type}" maxlength="3000" ${required?'required':''} value="${esc(current?.[key])}"></label>`}
async function openLead(id){
 current=id?await request('/'+id):null;
 $('#lead-title').textContent=current?.name||'Add prospect';
 $('#error').textContent='';
 $('#lead-quick-actions').innerHTML=current?`<div class="quick-stage-bar"><button type="button" class="quick-stage" data-quick-stage="Replied" ${current.stage==='Replied'?'disabled':''}>Mark Replied</button><button type="button" class="quick-stage" data-quick-stage="Meeting" ${current.stage==='Meeting'?'disabled':''}>Book Meeting</button><button type="button" class="quick-stage is-win" data-quick-stage="Client" ${current.stage==='Client'?'disabled':''}>Won Client</button></div>`:'';
 const repliedVal=current?.replied||'No';
 $('#fields').innerHTML=input('Prospect or company name','name','text',true)+input('Contact or profile link','contact')+'<div class="lead-pair">'+input('Outreach channel','channel')+input('Outreach account','account')+'</div><div class="lead-pair">'+input('Owner','owner')+input('Last contacted','last_contact','date')+'</div><div class="lead-pair"><label>Pipeline stage<select name="stage">'+stages.map(s=>`<option ${s===(current?.stage||'Prospect')?'selected':''}>${s}</option>`).join('')+'</select></label><label>Reply status<select name="replied"><option value="No"'+(repliedVal==='No'?' selected':'')+'>No reply yet</option><option value="Yes"'+(repliedVal==='Yes'?' selected':'')+'>Replied</option></select></label></div><div class="lead-pair">'+input('Sequence step','step')+input('Follow-up date','due','date')+'</div>'+input('Next action / to-do','task')+(current?.due?'<div class="queue-actions"><button type="button" class="secondary" data-action="snooze">Snooze 1 day</button><button type="button" class="secondary" data-action="sent">Mark sent</button></div>':'')+'<label>Activity note<textarea name="note" rows="2" maxlength="3000" placeholder="Add outreach note or reply summary…"></textarea></label>';
 $('#lead-delete-area').innerHTML=current?'<div class="panel-actions"><button type="button" class="danger" data-delete-start>Delete lead</button></div>':'';
 $('#history').innerHTML=current?'<h3>Activity history</h3>'+current.history.map(e=>`<div class="lead-event"><small>${esc(e.day)}</small><p>${esc(e.detail)}</p></div>`).join(''):'';
 $('#submit').textContent=current?'Save changes':'Add prospect';
 if(!$('#lead-dialog').open)$('#lead-dialog').showModal();
}
async function quickStageUpdate(stage){
 if(!current)return;
 const bar=$('#lead-quick-actions');
 bar.querySelectorAll('button').forEach(b=>b.disabled=true);
 $('#error').textContent='';
 try{
  const note=($('#lead-form').elements.note?.value||'').trim();
  const payload={id:current.id,version:current.version,stage,replied:'Yes',last_contact:current.last_contact||date(),...(note?{note}:{})};
  await request('',payload);
  await refresh();
  await openLead(current.id);
  showStatus(`Moved ${current.name} → ${stage}`);
 }catch(err){
  $('#error').textContent=err.message;
  bar.querySelectorAll('button').forEach(b=>{b.disabled=b.dataset.quickStage===current?.stage});
 }
}
async function quickUpdate(id,mode){
 const l=leads.find(x=>x.id===Number(id));if(!l)return;
 const payload=mode==='sent'?{id:l.id,version:l.version,due:'',task:'',last_contact:date(),stage:l.stage==='Prospect'?'Contacted':l.stage,note:'Follow-up sent'}:{id:l.id,version:l.version,due:nextDay(l.due),note:'Snoozed follow-up'};
 await request('',payload);await refresh();
 showStatus(mode==='sent'?`Marked follow-up sent for ${l.name}`:`Snoozed ${l.name} to ${payload.due}`);
}
$('#lead-quick-actions').onclick=e=>{
 const stage=e.target.closest('[data-quick-stage]')?.dataset.quickStage;
 if(stage)quickStageUpdate(stage);
};
$('#fields').onclick=e=>{
 const a=e.target.dataset.action;if(!a)return;
 const f=$('#lead-form').elements;
 if(a==='sent'){f.due.value='';f.task.value='';f.last_contact.value=date();if(f.stage.value==='Prospect')f.stage.value='Contacted';if(!f.note.value.includes('Follow-up sent'))f.note.value=['Follow-up sent',f.note.value].filter(Boolean).join(' · ')}
 else{f.due.value=nextDay(f.due.value)}
};
$('#lead-delete-area').onclick=async e=>{
 if(!current)return;
 if(e.target.matches('[data-delete-start]')){
  $('#lead-delete-area').innerHTML=`<div class="confirm-delete"><span>Delete <strong>${esc(current.name)}</strong> and its history?</span><div><button type="button" class="secondary" data-delete-cancel>Cancel</button><button type="button" class="danger-solid" data-delete-confirm>Confirm delete</button></div></div>`;
 }else if(e.target.matches('[data-delete-cancel]')){
  $('#lead-delete-area').innerHTML='<div class="panel-actions"><button type="button" class="danger" data-delete-start>Delete lead</button></div>';
 }else if(e.target.matches('[data-delete-confirm]')){
  try{
   e.target.disabled=true;
   await request('/'+current.id,undefined,'DELETE');
   $('#lead-dialog').close();
   showStatus(`Deleted ${current.name}`);
   current=null;
   await refresh();
  }catch(err){$('#error').textContent=err.message;e.target.disabled=false}
 }
};
$('#lead-form').onsubmit=async e=>{e.preventDefault();$('#submit').disabled=true;try{await request('',{...Object.fromEntries(new FormData(e.target)),...(current?{id:current.id,version:current.version}:{})});$('#lead-dialog').close();showStatus(current?'Lead updated':'Prospect added');await refresh()}catch(err){($('#lead-form').closest('dialog').open?$('#error'):$('#agency-status')).textContent=err.message}finally{$('#submit').disabled=false}};
$('#import-leads').onclick=openImportModal;
$('#import-close').onclick=$('#import-cancel').onclick=()=>$('#import-dialog').close();
$('#import-text').oninput=renderImportPreview;
for(const id of ['imp-channel','imp-owner','imp-account','imp-stage']){const el=$('#'+id);el.oninput=el.onchange=renderImportPreview}
$('#import-file').onchange=async e=>{
 const file=e.target.files?.[0];if(!file)return;
 $('#import-text').value=await file.text();
 renderImportPreview();
};
$('#import-submit').onclick=async()=>{
 const ready=parsedImport.filter(r=>r.status==='new').map(r=>r.item);
 if(!ready.length)return;
 const btn=$('#import-submit');btn.disabled=true;$('#import-error').textContent='';
 try{
  const s=await request('/import',{leads:ready});
  $('#import-dialog').close();
  $('#import-text').value='';
  await refresh();
  showStatus(`${s.created} imported · ${s.skipped} duplicate${s.skipped===1?'':'s'} skipped`);
 }catch(err){$('#import-error').textContent=err.message;btn.disabled=false}
};
$('#queue-filters').onchange=e=>{if(e.target.id==='filter-channel')channelFilter=e.target.value;if(e.target.id==='filter-stage')stageFilter=e.target.value;render()};
document.onclick=e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;
 if(d.page||d.metric){choose(d.page||d.metric);if(d.metric==='Follow-ups'){filter='Due';render()}}
 if(d.filter){filter=d.filter;render()}
 if(d.snooze)quickUpdate(d.snooze,'snooze').catch(err=>showStatus(err.message));
 if(d.sent)quickUpdate(d.sent,'sent').catch(err=>showStatus(err.message));
 if(d.open||b.id==='add-lead')openLead(d.open).catch(e=>showStatus(e.message));
 if(b.id==='close')$('#lead-dialog').close()
};
$('#search').oninput=render;$('#date').textContent=new Date().toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'});refresh().catch(e=>showStatus(e.message));
