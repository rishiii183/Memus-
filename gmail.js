const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { wrapSqlite } = require('./db');

const scope = 'https://www.googleapis.com/auth/gmail.readonly';
const query = 'in:anywhere -in:spam -in:trash {subject:"application received" subject:"thank you for applying" subject:"thanks for applying" subject:"your application" subject:"application submitted" subject:"you applied"}';
const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function problem(message,status=400){throw Object.assign(Error(message),{status})}

function ensureDb(input) {
 if (input && typeof input.get === 'function' && typeof input.all === 'function') return input;
 return wrapSqlite(input);
}

function receipt(message) {
 const headers=message.payload?.headers || [];
 const header=name=>headers.find(h=>h.name.toLowerCase()===name)?.value || '';
 const subject=header('subject');
 const snippet=(message.snippet||'').replaceAll('&#39;',"'").replaceAll('&amp;','&');
 const evidence=[subject,snippet];
 let company='',role='';
 for(const line of evidence){
  const pair=line.match(/(?:applying (?:for|to)|application (?:for|to)|you applied (?:for|to))\s+(?:the )?(.{2,100}?)\s+(?:at|with)\s+(.{2,80}?)(?:[.!|\n]|$)/i);
  if(pair){role=pair[1].replace(/\s+(position|role)$/i,'');company=pair[2];break}
 }
 if(!company)company=subject.match(/(?:sent to|submitted to|applying to) (.+?)[!.]?$/i)?.[1]||'';
 return {id:message.id,subject,from:header('from'),snippet,company,role,date:new Date(Number(message.internalDate)).toLocaleDateString('en-CA')};
}

async function matches(db,row){
 const jobs=await db.all('SELECT id,role,company,stage FROM jobs ORDER BY id DESC');
 return jobs.filter(j=>row.company&&row.role&&normalize(j.company)===normalize(row.company)&&normalize(j.role)===normalize(row.role));
}

async function commit(rawDb,write,email,cache,items){
 const db=ensureDb(rawDb);
 if(!Array.isArray(items)||!items.length||items.length>25)problem('Choose 1–25 receipts.');
 const summary={created:0,updated:0,skipped:0};
 return db.tx(async()=>{
  for(const item of items){
   const row=cache.get(item.id);
   if(!row)problem('Preview expired. Search again.');
   if(await db.get('SELECT 1 AS ok FROM gmail_receipts WHERE mailbox=? AND message=?',[email,row.id])){summary.skipped++;continue}
   const company=item.company?.trim(),role=item.role?.trim();
   if(!item.job&&(!company||!role))problem('Enter the company and role for each new application.');
   const exact=await matches(db,{company,role});
   let job=item.job?await db.get('SELECT id,stage FROM jobs WHERE id=?',[item.job]):exact[0];
   if(item.job&&!job)problem('Selected application is unavailable.');
   if(!item.job&&exact.length>1)problem('Several records match. Select the correct application.');
   let id=job?.id;
   if(['applied','interview','offer','rejected','withdrawn'].includes(job?.stage))summary.skipped++;
   else{
    const res=await write('applications',{...(id?{id}:{company,role}),applied_on:row.date});
    id=res.id;
    summary[id===job?.id?'updated':'created']++;
   }
   await db.run('INSERT INTO gmail_receipts(mailbox,message,job) VALUES(?,?,?)',[email,row.id,id]);
  }
  return summary;
 });
}

async function google(url,options){
 const r=await fetch(url,{...options,signal:AbortSignal.timeout(20000)});
 if(!r.ok)problem(r.status===401?'Gmail session expired. Disconnect and connect again.':'Google could not complete the request. Check Gmail API access and try again.',400);
 return r.json()
}

function gmail(rawDb,write){
 const db=ensureDb(rawDb);
 if(db.kind==='sqlite')db.raw.exec('CREATE TABLE IF NOT EXISTS gmail_receipts(mailbox TEXT,message TEXT,job INTEGER REFERENCES jobs(id),PRIMARY KEY(mailbox,message))');
 const sessions=new Map();
 return async function handle(req,res,u,send){
  const port=process.env.PORT||4173;
  const origin=(process.env.APP_URL||'http://127.0.0.1:'+port).replace(/\/$/,'');
  const expectedHost=new URL(origin).host;
  if(!process.env.APP_URL&&(req.headers.host!==expectedHost||!['127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)))problem('Open Gmail import on the laptop at '+origin,403);
  const callback=origin+'/gmail/callback';
  const token=req.headers.cookie?.match(/(?:^|; )gmail_session=([\w-]+)/)?.[1];
  for(const [k,v] of sessions)if(v.until<Date.now())sessions.delete(k);
  let s=sessions.get(token);
  if(!s&&u.pathname==='/api/gmail/status'){
   const id=randomUUID();s={cache:new Map(),until:Date.now()+3600000};sessions.set(id,s);
   res.setHeader('Set-Cookie','gmail_session='+id+'; HttpOnly; SameSite=Lax; Path=/'+(origin.startsWith('https://')?'; Secure':''));
  }
  if(!s)problem('Open Gmail import again.');
  const json=value=>send(200,JSON.stringify(value));
  if(u.pathname==='/gmail/callback'){
   if(!s.state||s.state!==u.searchParams.get('state'))problem('Connection expired. Open Gmail import again.');
   delete s.state;
   if(!u.searchParams.has('error')){
    const tokens=await google('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({...s.client,code:u.searchParams.get('code')||'',grant_type:'authorization_code',code_verifier:s.verifier,redirect_uri:callback})});
    const profile=await google('https://gmail.googleapis.com/gmail/v1/users/me/profile',{headers:{Authorization:'Bearer '+tokens.access_token}});
    s.access=tokens.access_token;s.email=profile.emailAddress;s.cache.clear();s.until=Date.now()+Math.min(tokens.expires_in||3600,3600)*1000;
   }
   delete s.client;delete s.verifier;
   res.writeHead(303,{Location:'/#gmail','Referrer-Policy':'no-referrer'});return res.end()
  }
  if(u.pathname==='/api/gmail/status'&&req.method==='GET')return json({email:s.email||'',configured:Boolean(process.env.GOOGLE_CLIENT_ID&&process.env.GOOGLE_CLIENT_SECRET)});
  if(req.method!=='POST'||!req.headers['content-type']?.startsWith('application/json'))problem('Use a JSON POST.');
  let raw='';for await(const c of req){raw+=c;if(raw.length>50000)problem('Request too large.')}
  let p;try{p=JSON.parse(raw)}catch{problem('Invalid JSON')}
  switch(u.pathname){
   case '/api/gmail/connect':{
    const client=p.credentials?.installed||p.credentials?.web;
    const client_id=client?.client_id||process.env.GOOGLE_CLIENT_ID,client_secret=client?.client_secret||process.env.GOOGLE_CLIENT_SECRET;
    if(!client_id||!client_secret)problem('Choose a Google OAuth client JSON file.');
    s.client={client_id,client_secret};s.state=randomUUID();s.verifier=randomBytes(32).toString('base64url');
    return json({url:'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id,redirect_uri:callback,response_type:'code',scope,state:s.state,code_challenge:createHash('sha256').update(s.verifier).digest('base64url'),code_challenge_method:'S256',prompt:'select_account'})})
   }
   case '/api/gmail/disconnect': sessions.delete(token);return json({})
  }
  if(!s.access)problem('Connect Gmail first.');
  if(u.pathname==='/api/gmail/preview'){
   const options={headers:{Authorization:'Bearer '+s.access}};
   const base='https://gmail.googleapis.com/gmail/v1/users/me/messages';
   const params=new URLSearchParams({q:query,maxResults:'20'});if(p.page)params.set('pageToken',p.page);
   const list=await google(base+'?'+params,options);const rows=[];
   for(let i=0;i<(list.messages||[]).length;i+=5){
    const batch=await Promise.all(list.messages.slice(i,i+5).map(m=>google(base+'/'+encodeURIComponent(m.id)+'?format=metadata&metadataHeaders=Subject&metadataHeaders=From',options)));
    for(const m of batch){
     const r=receipt(m);s.cache.set(r.id,r);
     const known=Boolean(await db.get('SELECT 1 AS ok FROM gmail_receipts WHERE mailbox=? AND message=?',[s.email,r.id]));
     rows.push({...r,known,matches:await matches(db,r)});
    }
   }
   return json({rows,next:list.nextPageToken||''})
  }
  if(u.pathname==='/api/gmail/import')return json(await commit(db,write,s.email,s.cache,p.items));
  problem('Unknown endpoint',404)
 }
}
module.exports={gmail,receipt,commit};
