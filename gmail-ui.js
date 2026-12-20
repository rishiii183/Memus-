(() => {
 const dialog=document.createElement('dialog');
 dialog.className='gmail-dialog';
 dialog.innerHTML='<div class="dialoghead"><h2>Import from Gmail</h2><button type="button" aria-label="Close" class="mail-close">×</button></div><div class="mail-body"></div><p role="status" class="mail-status"></p>';
 document.body.append(dialog);
 const body=dialog.querySelector('.mail-body'),status=dialog.querySelector('.mail-status');
 const selected=new Map();
 let next='',rows=new Map(),busy=false;
 dialog.querySelector('.mail-close').onclick=()=>dialog.close();
 function button(text,key){return '<button type="button" class="secondary" data-mail="'+key+'">'+text+'</button>'}
 async function show(){
  const state=await api('gmail/status');
  if(!state.email){
   body.innerHTML='<p>Connect a mailbox to review application receipts. You choose which records to add.</p>'+(state.configured?'':'<details open><summary>Set up Google access</summary><p>Enable the Gmail API in your Google Cloud project, add your Gmail address as a test user, and download a Desktop app OAuth client JSON.</p><a href="https://console.cloud.google.com/apis/library/gmail.googleapis.com" target="_blank" rel="noopener">Open Google Cloud ↗</a><label>OAuth client JSON <input type="file" accept=".json,application/json"></label></details>')+button('Connect Gmail','connect');
   return;
  }
  body.innerHTML='<p class="mail-account">'+esc(state.email)+' '+button('Disconnect','disconnect')+'</p><p>Review likely application receipts. Check the sender and date, then select confirmed submissions.</p><div class="receipts"></div><div class="mail-actions"></div>';
  await page('')
 }
 async function page(cursor){
  const data=await api('gmail/preview',{page:cursor});next=data.next;
  const container=body.querySelector('.receipts');
  for(const r of data.rows){
   if(rows.has(r.id))continue;rows.set(r.id,r);
   const exact=r.matches.length===1?r.matches[0]:null;
   const locked=r.known||exact?.stage==='applied';
   const card=document.createElement('article');card.className='receipt';card.dataset.receipt=r.id;
   card.innerHTML=`<label class="mail-check"><input type="checkbox" ${locked?'disabled':''}><strong>${esc(r.subject||'Untitled receipt')}</strong></label><small>${esc(r.from)} · ${esc(r.date)}</small><p>${esc(r.snippet)}</p>`+(locked?'<b class="badge">Already logged</b>':`<div class="mail-edit"><label>Company<input data-field="company" value="${esc(r.company)}"></label><label>Role<input data-field="role" value="${esc(r.role)}"></label></div><label>Match an existing opportunity<select><option value="">Create or match by company and role</option>${jobs.map(j=>`<option value="${j.id}" ${exact?.id===j.id?'selected':''}>${esc(j.company)} · ${esc(j.role)} (${j.stage})</option>`).join('')}</select></label>`);
   container.append(card)
  }
  if(!rows.size)container.textContent='No application receipts found.';
  body.querySelector('.mail-actions').innerHTML=(next?button('Load more','more'):'')+button('Import selected','import');count()
 }
 function count(){
  const b=body.querySelector('[data-mail=import]');if(b){b.textContent='Import selected ('+selected.size+')';b.disabled=!selected.size}
 }
 body.onchange=e=>{if(e.target.type!=='checkbox')return;const card=e.target.closest('article');if(e.target.checked)selected.set(card.dataset.receipt,card);else selected.delete(card.dataset.receipt);count()};
 async function run(fn){if(busy)return;busy=true;body.inert=true;status.textContent='Loading…';try{await fn();if(status.textContent==='Loading…')status.textContent=''}catch(e){status.textContent=e.message}finally{busy=false;body.inert=false}}
 body.onclick=e=>{
  const key=e.target.closest('[data-mail]')?.dataset.mail;if(!key)return;
  run(async()=>{
   if(key==='connect'){
    const input=body.querySelector('[type=file]');if(input&&!input.files.length)throw Error('Choose your OAuth client JSON first.');
    const credentials=input?JSON.parse(await input.files[0].text()):undefined;
    const {url}=await api('gmail/connect',{credentials});location.assign(url)
   }else if(key==='more')await page(next);
   else if(key==='disconnect'){await api('gmail/disconnect',{});rows.clear();selected.clear();await show()}
   else{
    const items=Array.from(selected,([id,card])=>({id,company:card.querySelector('[data-field=company]').value,role:card.querySelector('[data-field=role]').value,job:Number(card.querySelector('select').value)||undefined}));
    const s=await api('gmail/import',{items});await refresh();
    rows.clear();selected.clear();body.innerHTML='<p>Import complete.</p><p>'+s.created+' created · '+s.updated+' saved openings updated · '+s.skipped+' already logged</p>'+button('Close','done');
    body.querySelector('[data-mail=done]').onclick=e=>{e.stopPropagation();dialog.close()}
   }
  })
 };
 function open(){selected.clear();rows.clear();body.replaceChildren();dialog.showModal();run(async()=>{await refresh();await show()})}
 $('#gmail').onclick=open;
 if(location.hash==='#gmail'){history.replaceState(null,'','/');open()}
})();
