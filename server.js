const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const host = process.env.HOST || '127.0.0.1';
const key = process.env.CRM_TOKEN;
if (host !== '127.0.0.1' && !key) throw Error('Set CRM_TOKEN for network access');
const db = new DatabaseSync(process.env.CRM_DB || 'crm.sqlite');
db.exec(`PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY, company TEXT, role TEXT, url TEXT UNIQUE, source TEXT, stage TEXT, applied TEXT, via TEXT, recipient TEXT, due TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,job INTEGER REFERENCES jobs(id), day TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS retries(k TEXT PRIMARY KEY, payload TEXT, response TEXT);`);
const today = () => new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function fail(message,status=400){throw Object.assign(Error(message),{status})}
function write(route,p){
 for(const [k,v] of Object.entries(p)){
  if(k==='id'){if(!Number.isSafeInteger(v)||v<1)fail('Invalid id');continue}
  if(typeof v!=='string'||v.length>3000)fail('Invalid '+k);
  p[k]=v.trim();
 }
 for(const k of ['applied_on','follow_up_on']) if(p[k] && (!/^\d{4}-\d\d-\d\d$/.test(p[k]) || !Number.isFinite(Date.parse(p[k])) || new Date(p[k]).toISOString().slice(0,10)!==p[k]))fail('Invalid date');
 if(p.url){let u;try{u=new URL(p.url)}catch{fail('Invalid URL')}if(!['http:','https:'].includes(u.protocol))fail('Use a web URL');u.hash='';p.url=u.href}
 let job=p.id?db.prepare('SELECT * FROM jobs WHERE id=?').get(p.id):p.url&&db.prepare('SELECT * FROM jobs WHERE url=?').get(p.url);
 if(p.id&&!job)fail('Unknown job',404);
 let day=today(), detail;
 if(route==='followups'){
  if(!p.id)fail('Provide id');
  detail=p.note||'Follow-up sent';
  db.prepare('UPDATE jobs SET due=?,note=? WHERE id=?').run(p.follow_up_on||null,p.next_action||'',job.id);
 }else{
 const stage=route==='applications'?'applied':'saved';
 if(!job){
 if(!p.role||!p.company)fail('Provide company and role');
 const r=db.prepare('INSERT INTO jobs(company,role,url,source,stage) VALUES(?,?,?,?,?)').run(p.company,p.role,p.url||null,p.source||'',stage);
 job={id:Number(r.lastInsertRowid),stage};
 }else if(stage==='saved'||job.applied)return {id:job.id,stage:job.stage};
 detail=stage==='saved'?'Opening saved':'Application submitted'+(p.via?' via '+p.via:'');
 if(stage==='applied'){
 day=p.applied_on||day;
 db.prepare('UPDATE jobs SET stage=?, applied=?,via=?,recipient=?,due=?,note=?,source=COALESCE(NULLIF(source,\'\'),?) WHERE id=?').run(stage,day,p.via||'',p.to||'',p.follow_up_on||null,p.next_action||'',p.source||'',job.id);
 }
 job.stage=stage;
 }
 db.prepare('INSERT INTO events(job,day,detail) VALUES(?,?,?)').run(job.id,day,detail);
 return {id:job.id,stage:job.stage};
}
const leads=require('./agency').agency(db,fail,today);
const handleGmail=require("./gmail").gmail(db,write);
http.createServer(async(req,res)=>{
 const u=new URL(req.url,'http://localhost');
 function send(status,body,type='application/json'){res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store'});res.end(body)}
 try{
 if(u.pathname==='/gmail/callback')return await handleGmail(req,res,u,send);
 if(!u.pathname.startsWith('/api/')){
 const file={'/':'index.html','/agency':'agency.html','/jobs':'index.html','/agency-ui.js':'agency-ui.js','/save':'index.html','/ui.js':'ui.bundle.js','/gmail-ui.js':'gmail-ui.js','/app.js':'app.js','/style.css':'style.css'}[u.pathname];
 if(!file)return send(404,'{}');
 return send(200,fs.readFileSync(path.join(__dirname,file)),({'js':'text/javascript','css':'text/css','html':'text/html'})[file.split('.').pop()]+'; charset=utf-8');
 }
 if(key&&req.headers.authorization!=='Bearer '+key)fail('Token required',401);
 if(req.headers.origin && req.headers.origin!== 'http://'+req.headers.host && req.headers.origin!=='https://'+req.headers.host)fail('Invalid origin',403);
 if(u.pathname.startsWith('/api/gmail/'))return await handleGmail(req,res,u,send);
 const route=u.pathname.slice(5);
 if(req.method==='GET'){
 if(route.startsWith('agency/'))return send(200,JSON.stringify(leads.read(route)));
 if(route==='jobs'){
 const filter=u.searchParams.get('filter');
 const rows=filter==='due'?db.prepare('SELECT id,company,role,url,recipient,due,note FROM jobs WHERE due<=? ORDER BY due').all(today()):filter==='saved'?db.prepare("SELECT id,company,role,url FROM jobs WHERE stage='saved' ORDER BY id DESC").all():db.prepare('SELECT * FROM jobs ORDER BY id DESC').all();
 return send(200,JSON.stringify(rows))}
 if(/^jobs\/\d+\/events$/.test(route))return send(200,JSON.stringify(db.prepare('SELECT day,detail FROM events WHERE job=? ORDER BY id DESC').all(+route.split('/')[1])));
 }
 if(req.method!=='POST'||!['agency/leads','saved','applications','followups'].includes(route))fail('Unknown endpoint',404);
 if(!req.headers['content-type']?.startsWith('application/json'))fail('Use JSON',415);
 let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>20000)fail('Body too large',413)}
 let p;try{p=JSON.parse(raw)}catch{fail('Invalid JSON')}if(!p||Array.isArray(p)||typeof p!=='object')fail('Expected object');
 db.exec('BEGIN IMMEDIATE');
 try{const k=req.headers['idempotency-key'];const old=k&&db.prepare('SELECT * FROM retries WHERE k=?').get(k);
 if(old&&old.payload!==route+raw)fail('Key already used',409);
 const response=old?old.response:JSON.stringify(route==='agency/leads'?leads.write(route,p):write(route,p));
 if(k&&!old)db.prepare('INSERT INTO retries VALUES(?,?,?)').run(k,route+raw,response);
 db.exec('COMMIT');send(200,response)
 }catch(e){db.exec('ROLLBACK');throw e}
 }catch(e){send(e.status||500,JSON.stringify({error:e.status?e.message:'Request failed'}))}
}).listen(Number(process.env.PORT||4173),host,()=>console.log('Mamius CRM listening on '+host+':'+(process.env.PORT||4173)));
