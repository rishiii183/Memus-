const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {Readable}=require('node:stream');
const {gmail}=require('./gmail');

test('Gmail preview, selection and atomic duplicate checks',async t=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE jobs(id INTEGER PRIMARY KEY,company TEXT,role TEXT,stage TEXT)');
 const handle=gmail(db,(_route,p)=>{
  if(p.id){db.prepare("UPDATE jobs SET stage='applied' WHERE id=?").run(p.id);return {id:p.id}}
  return {id:Number(db.prepare("INSERT INTO jobs(company,role,stage) VALUES(?,?,'applied')").run(p.company,p.role).lastInsertRowid)}
 });
 let cookie;
 async function call(path,body){
  const req=Readable.from(body?[JSON.stringify(body)]:[]);
  req.method=body?'POST':'GET';req.headers={host:'127.0.0.1:'+(process.env.PORT||4173),cookie,'content-type':'application/json'};
  req.socket={remoteAddress:'127.0.0.1'};
  let value;const res={setHeader(k,v){cookie=v.split(';')[0]},writeHead(){},end(){}};
  await handle(req,res,new URL(path,'http://localhost'),(_,v)=>value=JSON.parse(v));return value
 }
 t.mock.method(global,'fetch',async url=>{
  let data;
  if(url.includes('oauth2.googleapis.com'))data={access_token:'fixture',expires_in:3600};
  else if(url.endsWith('/profile'))data={emailAddress:'fixture@example.test'};
  else if(url.includes('maxResults'))data={messages:['one','two','three'].map(id=>({id}))};
  else {const id=new URL(url).pathname.split('/').pop();data={id,internalDate:'1700000000000',payload:{headers:[{name:'Subject',value:'Thank you for applying for Engineer at '+id}]}}}
  return new Response(JSON.stringify(data))
 });
 await call('/api/gmail/status');
 const {url}=await call('/api/gmail/connect',{credentials:{installed:{client_id:'id',client_secret:'secret'}}});
 await call('/gmail/callback?code=code&state='+new URL(url).searchParams.get('state'));
 const {rows}=await call('/api/gmail/preview',{});
 assert.equal(rows.length,3);
 assert.equal(rows[0].role,'Engineer');
 // Another writer submits after preview and before selection is confirmed.
 db.prepare("INSERT INTO jobs(company,role,stage) VALUES('ONE','Engineer','applied')").run();
 const items=rows.slice(0,2);
 assert.deepEqual(await call('/api/gmail/import',{items}),{created:1,updated:0,skipped:1});
 assert.deepEqual(await call('/api/gmail/import',{items}),{created:0,updated:0,skipped:2});
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM jobs').get().n,2);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE company='three'").get().n,0);
 db.close()
});
