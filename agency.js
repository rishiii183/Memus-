const stages = ['Prospect','Contacted','Replied','Meeting','Proposal','Client'];
function agency(db,fail,today){
 db.exec(`CREATE TABLE IF NOT EXISTS leads(
 id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL, channel TEXT NOT NULL,
 owner TEXT NOT NULL, stage TEXT NOT NULL, due TEXT NOT NULL, task TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE IF NOT EXISTS lead_history(id INTEGER PRIMARY KEY, lead INTEGER NOT NULL REFERENCES leads(id), day TEXT NOT NULL, detail TEXT NOT NULL);`);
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
   const values=['name','contact','channel','owner','stage','due','task','note'].map(k=>{
    const v=p[k]??(lead?.[k]??(k==='stage'?'Prospect':''));
    if(typeof v!=='string'||v.length>3000)fail('Invalid '+k);
    return v.trim();
   });
   const [name,contact,channel,owner,stage,due,task,note]=values;
   if(!name||!stages.includes(stage))fail('Enter a name and valid stage.');
   if(due&&(!/^\d{4}-\d\d-\d\d$/.test(due)||!Number.isFinite(Date.parse(due))||new Date(due).toISOString().slice(0,10)!==due))fail('Invalid follow-up date.');
   let id=lead?.id;
   if(lead){
    db.prepare('UPDATE leads SET name=?,contact=?,channel=?,owner=?,stage=?,due=?,task=?,version=version+1 WHERE id=?').run(...values.slice(0,7),id);
    if(stage!==lead.stage)record(id,lead.stage+' → '+stage);
    if(due!==lead.due||task!==lead.task)record(id,due?'Follow-up scheduled for '+due+(task?' · '+task:''):'Follow-up cleared');
   }else{
    id=Number(db.prepare('INSERT INTO leads(name,contact,channel,owner,stage,due,task) VALUES(?,?,?,?,?,?,?)').run(...values.slice(0,7)).lastInsertRowid);
    record(id,stage+' added');
    if(due)record(id,'Follow-up scheduled for '+due);
   }
   if(note)record(id,note);
   return {id};
  }
 }
}
module.exports={agency};
