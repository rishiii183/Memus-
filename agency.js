const stages = ['Prospect','Contacted','Replied','Meeting','Proposal','Client'];
const repliedStages = new Set(['Replied','Meeting','Proposal','Client']);
const validDate = d => /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d;
function agency(db,fail,today){
 db.exec(`CREATE TABLE IF NOT EXISTS leads(
 id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL, channel TEXT NOT NULL,
 owner TEXT NOT NULL, stage TEXT NOT NULL, due TEXT NOT NULL, task TEXT NOT NULL,
 account TEXT NOT NULL DEFAULT '', last_contact TEXT NOT NULL DEFAULT '',
 replied TEXT NOT NULL DEFAULT 'No', step TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE IF NOT EXISTS lead_history(id INTEGER PRIMARY KEY, lead INTEGER NOT NULL REFERENCES leads(id), day TEXT NOT NULL, detail TEXT NOT NULL);`);
 const cols = new Set(db.prepare('PRAGMA table_info(leads)').all().map(c=>c.name));
 for(const [col,def] of [['account',"''"],['last_contact',"''"],['replied',"'No'"],['step',"''"]]){
  if(!cols.has(col)) db.exec(`ALTER TABLE leads ADD COLUMN ${col} TEXT NOT NULL DEFAULT ${def}`);
 }
 const record=(id,detail)=>db.prepare('INSERT INTO lead_history(lead,day,detail) VALUES(?,?,?)').run(id,today(),detail);
 return {
  read(route){
   if(route==='agency/leads')return db.prepare('SELECT * FROM leads ORDER BY id DESC').all();
   const m=route.match(/^agency\/leads\/(\d+)$/);
   if(!m)fail('Unknown endpoint',404);
   const job=db.prepare('SELECT * FROM leads WHERE id=?').get(Number(m[1]));
   if(!job)fail('Lead not found',404);
   return {...job,history:db.prepare('SELECT day,detail FROM lead_history WHERE lead=? ORDER BY id DESC').all(job.id)};
  },
  write(route,p){
   if(route!=='agency/leads')fail('Unknown endpoint',404);
   const lead=p.id?this.read('agency/leads/'+p.id):null;
   if(lead&&p.version!==lead.version)fail('This lead has changed. Reopen it before saving.',409);
   const defaults={stage:'Prospect',replied:'No'};
   const fields=['name','contact','channel','owner','stage','due','task','account','last_contact','replied','step','note'];
   const values=fields.map(k=>{
    const v=p[k]??(lead?.[k]??(defaults[k]||''));
    if(typeof v!=='string'||v.length>3000)fail('Invalid '+k);
    return v.trim();
   });
   const map=Object.fromEntries(fields.map((k,i)=>[k,values[i]]));
   if(!map.name||!stages.includes(map.stage))fail('Enter a name and valid stage.');
   if(map.due&&!validDate(map.due))fail('Invalid follow-up date.');
   if(map.last_contact&&!validDate(map.last_contact))fail('Invalid last contact date.');
   if(!['Yes','No'].includes(map.replied))fail('Invalid reply status.');
   const stageChanged=!lead||lead.stage!==map.stage;
   if(stageChanged&&repliedStages.has(map.stage)&&map.replied==='No')map.replied='Yes';
   if(stageChanged&&map.stage==='Contacted'&&!map.last_contact)map.last_contact=today();
   const colsToSave=['name','contact','channel','owner','stage','due','task','account','last_contact','replied','step'];
   const rowVals=colsToSave.map(k=>map[k]);
   let id=lead?.id;
   if(lead){
    db.prepare(`UPDATE leads SET ${colsToSave.map(k=>k+'=?').join(',')},version=version+1 WHERE id=?`).run(...rowVals,id);
    if(map.stage!==lead.stage)record(id,lead.stage+' → '+map.stage);
    if(map.replied!==lead.replied)record(id,map.replied==='Yes'?'Reply logged':'Reply status reset');
    if(map.due!==lead.due||map.task!==lead.task)record(id,map.due?'Follow-up scheduled for '+map.due+(map.task?' · '+map.task:''):'Follow-up cleared');
    if(map.step!==lead.step&&map.step)record(id,'Sequence: '+map.step);
   }else{
    id=Number(db.prepare(`INSERT INTO leads(${colsToSave.join(',')}) VALUES(${colsToSave.map(()=>'?').join(',')})`).run(...rowVals).lastInsertRowid);
    record(id,map.stage+' added');
    if(map.due)record(id,'Follow-up scheduled for '+map.due+(map.task?' · '+map.task:''));
   }
   if(map.note)record(id,map.note);
   return {id};
  },
  remove(id){
   const lead=db.prepare('SELECT id FROM leads WHERE id=?').get(id);
   if(!lead)fail('Lead not found',404);
   db.prepare('DELETE FROM lead_history WHERE lead=?').run(id);
   db.prepare('DELETE FROM leads WHERE id=?').run(id);
   return {deleted:true,id};
  },
  importBatch(items){
   if(!Array.isArray(items)||!items.length||items.length>200)fail('Provide 1–200 leads to import.');
   const seen=new Set(db.prepare('SELECT name,contact FROM leads').all().map(r=>r.name.trim().toLowerCase()+'\0'+r.contact.trim().toLowerCase()));
   const stageMap=new Map(stages.map(s=>[s.toLowerCase(),s]));
   const ids=[];let created=0,skipped=0;
   for(let i=0;i<items.length;i++){
    const raw=items[i];
    if(!raw||typeof raw!=='object'||Array.isArray(raw))fail(`Row ${i+1}: invalid lead object.`);
    const name=typeof raw.name==='string'?raw.name.trim():'';
    if(!name)fail(`Row ${i+1}: enter a prospect or company name.`);
    const contact=typeof raw.contact==='string'?raw.contact.trim():'';
    const key=name.toLowerCase()+'\0'+contact.toLowerCase();
    if(seen.has(key)){skipped++;continue}
    seen.add(key);
    const stageRaw=typeof raw.stage==='string'?raw.stage.trim():'';
    const stage=stageRaw?(stageMap.get(stageRaw.toLowerCase())||fail(`Row ${i+1}: invalid stage "${stageRaw}".`)):'Prospect';
    const repliedRaw=typeof raw.replied==='string'?raw.replied.trim().toLowerCase():'';
    const replied=['yes','true','1','y'].includes(repliedRaw)?'Yes':(repliedRaw===''||['no','false','0','n'].includes(repliedRaw))?'No':fail(`Row ${i+1}: invalid reply status "${raw.replied}".`);
    const payload={...raw,id:undefined,name,contact,stage,replied};
    delete payload.id;delete payload.version;
    try{
     ids.push(this.write('agency/leads',payload).id);
     created++;
    }catch(e){
     fail(`Row ${i+1} (${name}): ${e.message}`,e.status||400);
    }
   }
   return {created,skipped,ids};
  }
 }
}
module.exports={agency};
