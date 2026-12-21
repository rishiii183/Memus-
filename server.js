const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('./db');
const { agency } = require('./agency');
const { gmail } = require('./gmail');

try {
 const envPath = path.join(__dirname, '.env');
 if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
 }
} catch {}

const JOB_STAGES = ['saved', 'in_progress', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'];
const SUBMITTED_STAGES = new Set(['applied', 'interview', 'offer', 'rejected', 'withdrawn']);
const STAGE_LABELS = {
 saved: 'Saved',
 in_progress: 'In progress',
 applied: 'Applied',
 interview: 'Interview',
 offer: 'Offer',
 rejected: 'Rejected',
 withdrawn: 'Withdrawn'
};

const host = process.env.HOST || '127.0.0.1';
const key = process.env.CRM_TOKEN;
if (host !== '127.0.0.1' && !key) throw Error('Set CRM_TOKEN for network access');

const today = () => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dayOffset = offset => {
 const d = new Date();
 d.setDate(d.getDate() + offset);
 return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
};

function fail(message, status = 400) {
 throw Object.assign(Error(message), { status });
}

function validateFields(p) {
 const out = {};
 for (const [k, v] of Object.entries(p)) {
  if (k === 'id') {
   if (!Number.isSafeInteger(v) || v < 1) fail('Invalid id');
   out.id = v;
   continue;
  }
  if (v === null || v === undefined) {
   out[k] = '';
   continue;
  }
  if (typeof v !== 'string' || v.length > 3000) fail('Invalid ' + k);
  out[k] = v.trim();
 }
 for (const k of ['applied_on', 'follow_up_on']) {
  if (out[k] && (!/^\d{4}-\d\d-\d\d$/.test(out[k]) || !Number.isFinite(Date.parse(out[k])) || new Date(out[k]).toISOString().slice(0, 10) !== out[k])) {
   fail('Invalid date');
  }
 }
 if (out.stage && !JOB_STAGES.includes(out.stage)) fail('Invalid stage');
 if (out.url) {
  let u;
  try { u = new URL(out.url); } catch { fail('Invalid URL'); }
  if (!['http:', 'https:'].includes(u.protocol)) fail('Use a web URL');
  u.hash = '';
  out.url = u.href;
 }
 return out;
}

async function readJson(req, maxBytes = 20000) {
 if (!req.headers['content-type']?.startsWith('application/json')) fail('Use JSON', 415);
 let raw = '';
 for await (const chunk of req) {
  raw += chunk;
  if (raw.length > maxBytes) fail('Body too large', 413);
 }
 let p;
 try { p = JSON.parse(raw); } catch { fail('Invalid JSON'); }
 if (!p || Array.isArray(p) || typeof p !== 'object') fail('Expected object');
 return { raw, p };
}

async function start() {
 const db = await openDb();
 const recordEvent = (jobId, day, detail) => db.run('INSERT INTO events(job,day,detail) VALUES(?,?,?)', [jobId, day, detail]);

 async function write(route, rawPayload) {
  const p = validateFields(rawPayload);
  let job = p.id
   ? await db.get('SELECT * FROM jobs WHERE id=?', [p.id])
   : p.url && await db.get('SELECT * FROM jobs WHERE url=?', [p.url]);
  if (p.id && !job) fail('Unknown job', 404);

  let day = today();
  let detail;

  if (route === 'followups') {
   if (!p.id) fail('Provide id');
   detail = p.note || 'Follow-up sent';
   await db.run('UPDATE jobs SET due=?,note=? WHERE id=?', [p.follow_up_on || null, p.next_action || '', job.id]);
   await recordEvent(job.id, day, detail);
   return { id: job.id, stage: job.stage };
  }

  const stage = route === 'applications' ? (p.stage || 'applied') : 'saved';
  const isSubmitted = SUBMITTED_STAGES.has(stage);

  if (!job) {
   if (!p.role || !p.company) fail('Provide company and role');
   const id = await db.insert(
    'INSERT INTO jobs(company,role,url,source,stage,due,note) VALUES(?,?,?,?,?,?,?)',
    [p.company, p.role, p.url || null, p.source || '', stage, p.follow_up_on || null, p.next_action || '']
   );
   job = { id, stage, applied: null, source: p.source || '' };
   if (stage === 'saved') {
    detail = 'Opening saved';
   } else if (stage === 'in_progress') {
    detail = p.note ? 'In progress · ' + p.note : 'Application started';
   } else {
    day = p.applied_on || day;
    await db.run(
     'UPDATE jobs SET applied=?,via=?,recipient=?,due=?,note=? WHERE id=?',
     [day, p.via || '', p.to || '', p.follow_up_on || null, p.next_action || '', job.id]
    );
    detail = (stage === 'applied' ? 'Application submitted' + (p.via ? ' via ' + p.via : '') : STAGE_LABELS[stage] + ' logged') + (p.note ? ' · ' + p.note : '');
   }
   await recordEvent(job.id, day, detail);
   return { id: job.id, stage };
  }

  if (stage === 'saved') return { id: job.id, stage: job.stage };
  if (route === 'applications' && stage === 'applied' && job.applied) {
   return { id: job.id, stage: job.stage };
  }

  const prevStage = job.stage;
  if (stage === 'in_progress') {
   if (job.applied && SUBMITTED_STAGES.has(prevStage) && !p.stage) {
    return { id: job.id, stage: prevStage };
   }
   await db.run(
    "UPDATE jobs SET stage='in_progress',via=COALESCE(NULLIF(?,''),via),recipient=COALESCE(NULLIF(?,''),recipient),due=?,note=?,source=COALESCE(NULLIF(source,''),?) WHERE id=?",
    [p.via || '', p.to || '', p.follow_up_on !== undefined ? (p.follow_up_on || null) : job.due, p.next_action !== undefined ? p.next_action : (job.note || ''), p.source || '', job.id]
   );
   detail = p.note || (prevStage === 'in_progress' ? 'Progress updated' : STAGE_LABELS[prevStage] + ' → In progress');
  } else if (isSubmitted) {
   day = p.applied_on || job.applied || day;
   await db.run(
    "UPDATE jobs SET stage=?,applied=COALESCE(?,applied),via=COALESCE(NULLIF(?,''),via),recipient=COALESCE(NULLIF(?,''),recipient),due=?,note=?,source=COALESCE(NULLIF(source,''),?) WHERE id=?",
    [stage, p.applied_on || (job.applied ? null : day), p.via || '', p.to || '', p.follow_up_on !== undefined ? (p.follow_up_on || null) : job.due, p.next_action !== undefined ? p.next_action : (job.note || ''), p.source || '', job.id]
   );
   if (stage === 'applied' && !job.applied) {
    detail = 'Application submitted' + (p.via ? ' via ' + p.via : '') + (p.note ? ' · ' + p.note : '');
   } else {
    detail = (prevStage !== stage ? STAGE_LABELS[prevStage] + ' → ' + STAGE_LABELS[stage] : 'Application updated') + (p.note ? ' · ' + p.note : '');
   }
  }
  await recordEvent(job.id, day, detail);
  return { id: job.id, stage };
 }

 async function setJobStage(jobId, rawPayload) {
  const p = validateFields({ ...rawPayload, id: jobId });
  const job = await db.get('SELECT * FROM jobs WHERE id=?', [jobId]);
  if (!job) fail('Unknown job', 404);
  if (!p.stage) fail('Provide stage');

  const prevStage = job.stage;
  const nextStage = p.stage;
  const day = p.applied_on || today();
  const appliedDate = SUBMITTED_STAGES.has(nextStage)
   ? (p.applied_on || job.applied || day)
   : (nextStage === 'saved' || nextStage === 'in_progress' ? null : job.applied);
  const due = Object.prototype.hasOwnProperty.call(rawPayload, 'follow_up_on') ? (p.follow_up_on || null) : job.due;
  const nextAction = Object.prototype.hasOwnProperty.call(rawPayload, 'next_action') ? p.next_action : (job.note || '');
  const via = Object.prototype.hasOwnProperty.call(rawPayload, 'via') ? p.via : (job.via || '');
  const recipient = Object.prototype.hasOwnProperty.call(rawPayload, 'to')
   ? p.to
   : Object.prototype.hasOwnProperty.call(rawPayload, 'recipient') ? p.recipient : (job.recipient || '');

  await db.run(
   'UPDATE jobs SET stage=?,applied=?,via=?,recipient=?,due=?,note=? WHERE id=?',
   [nextStage, appliedDate, via, recipient, due, nextAction, job.id]
  );

  const parts = [];
  if (prevStage !== nextStage) parts.push((STAGE_LABELS[prevStage] || prevStage) + ' → ' + STAGE_LABELS[nextStage]);
  if (p.note) parts.push(p.note);
  if (!parts.length) parts.push('Stage confirmed: ' + STAGE_LABELS[nextStage]);
  await recordEvent(job.id, day, parts.join(' · '));
  return { id: job.id, stage: nextStage };
 }

 async function updateJob(jobId, rawPayload) {
  const p = validateFields({ ...rawPayload, id: jobId });
  const job = await db.get('SELECT * FROM jobs WHERE id=?', [jobId]);
  if (!job) fail('Unknown job', 404);

  const has = k => Object.prototype.hasOwnProperty.call(rawPayload, k);
  const company = has('company') ? p.company : (job.company || '');
  const role = has('role') ? p.role : (job.role || '');
  if (!company || !role) fail('Provide company and role');

  const url = has('url') ? (p.url || null) : (job.url || null);
  if (url && url !== job.url) {
   const existing = await db.get('SELECT id FROM jobs WHERE url=? AND id<>?', [url, job.id]);
   if (existing) fail('Another opportunity already uses this listing URL.', 409);
  }

  const source = has('source') ? p.source : (job.source || '');
  const stage = has('stage') ? p.stage : job.stage;
  if (!JOB_STAGES.includes(stage)) fail('Invalid stage');

  const applied = has('applied_on')
   ? (p.applied_on || null)
   : has('applied')
    ? (p.applied || null)
    : SUBMITTED_STAGES.has(stage)
     ? (job.applied || today())
     : (stage === 'saved' || stage === 'in_progress' ? null : job.applied);

  const via = has('via') ? p.via : (job.via || '');
  const recipient = has('recipient') ? p.recipient : has('to') ? p.to : (job.recipient || '');
  const due = has('follow_up_on') ? (p.follow_up_on || null) : has('due') ? (p.due || null) : (job.due || null);
  const note = has('next_action') ? p.next_action : has('next_note') ? p.next_note : (job.note || '');

  await db.run(
   'UPDATE jobs SET company=?,role=?,url=?,source=?,stage=?,applied=?,via=?,recipient=?,due=?,note=? WHERE id=?',
   [company, role, url, source, stage, applied, via, recipient, due, note, job.id]
  );

  const day = today();
  if (stage !== job.stage) {
   await recordEvent(job.id, day, (STAGE_LABELS[job.stage] || job.stage) + ' → ' + STAGE_LABELS[stage]);
  }
  if (due !== (job.due || null) || note !== (job.note || '')) {
   await recordEvent(job.id, day, due ? 'Follow-up scheduled for ' + due + (note ? ' · ' + note : '') : 'Follow-up cleared');
  }
  if (p.note) {
   await recordEvent(job.id, day, p.note);
  } else if (stage === job.stage && due === (job.due || null) && note === (job.note || '')) {
   if (company !== job.company || role !== job.role || url !== job.url || source !== (job.source || '') || via !== (job.via || '') || recipient !== (job.recipient || '') || applied !== (job.applied || null)) {
    await recordEvent(job.id, day, 'Details updated');
   }
  }
  return { id: job.id, stage };
 }

 async function deleteJob(jobId) {
  const job = await db.get('SELECT id FROM jobs WHERE id=?', [jobId]);
  if (!job) fail('Unknown job', 404);
  await db.run('DELETE FROM events WHERE job=?', [jobId]);
  await db.run('DELETE FROM gmail_receipts WHERE job=?', [jobId]);
  await db.run('DELETE FROM jobs WHERE id=?', [jobId]);
  return { deleted: true, id: jobId };
 }

 const leads = agency(db, fail, today);
 const handleGmail = gmail(db, write);
 const port = Number(process.env.PORT || 4173);

 http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  function send(status, body, type = 'application/json') {
   res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
   res.end(body);
  }
  try {
   if (u.pathname === '/gmail/callback') return await handleGmail(req, res, u, send);
   if (u.pathname === '/api/health') {
    return send(200, JSON.stringify({ ok: true, db: db.kind === 'postgres' ? 'supabase' : 'sqlite' }));
   }
   if (!u.pathname.startsWith('/api/')) {
    const file = {
     '/': 'index.html',
     '/agency': 'agency.html',
     '/jobs': 'index.html',
     '/agency-ui.js': 'agency-ui.js',
     '/save': 'index.html',
     '/ui.js': 'ui.bundle.js',
     '/gmail-ui.js': 'gmail-ui.js',
     '/app.js': 'app.js',
     '/style.css': 'style.css'
    }[u.pathname];
    if (!file) return send(404, '{}');
    return send(200, fs.readFileSync(path.join(__dirname, file)), ({ js: 'text/javascript', css: 'text/css', html: 'text/html' })[file.split('.').pop()] + '; charset=utf-8');
   }
   if (key && req.headers.authorization !== 'Bearer ' + key) fail('Token required', 401);
   if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host && req.headers.origin !== 'https://' + req.headers.host) fail('Invalid origin', 403);
   if (u.pathname.startsWith('/api/gmail/')) return await handleGmail(req, res, u, send);

   const route = u.pathname.slice(5);

   if (req.method === 'GET') {
    if (route.startsWith('agency/')) return send(200, JSON.stringify(await leads.read(route)));
    if (route === 'jobs') {
     const filter = u.searchParams.get('filter');
     const sourceFilter = u.searchParams.get('source');
     const stageFilter = u.searchParams.get('stage');
     let rows;
     if (filter === 'due') rows = await db.all('SELECT id,company,role,url,source,stage,recipient,due,note FROM jobs WHERE due<=? ORDER BY due', [today()]);
     else if (filter === 'saved') rows = await db.all("SELECT id,company,role,url,source,stage FROM jobs WHERE stage='saved' ORDER BY id DESC");
     else if (filter === 'in_progress') rows = await db.all("SELECT id,company,role,url,source,stage,due,note FROM jobs WHERE stage='in_progress' ORDER BY id DESC");
     else if (filter === 'today') rows = await db.all('SELECT * FROM jobs WHERE applied=? ORDER BY id DESC', [today()]);
     else if (filter === 'yesterday') rows = await db.all('SELECT * FROM jobs WHERE applied=? ORDER BY id DESC', [dayOffset(-1)]);
     else if (filter === 'active') rows = await db.all("SELECT * FROM jobs WHERE stage NOT IN ('rejected','withdrawn') ORDER BY id DESC");
     else rows = await db.all('SELECT * FROM jobs ORDER BY id DESC');
     if (sourceFilter) rows = rows.filter(r => (r.source || '').toLowerCase() === sourceFilter.toLowerCase());
     if (stageFilter) rows = rows.filter(r => r.stage === stageFilter);
     return send(200, JSON.stringify(rows));
    }
    const jobMatch = route.match(/^jobs\/(\d+)$/);
    if (jobMatch) {
     const job = await db.get('SELECT * FROM jobs WHERE id=?', [Number(jobMatch[1])]);
     if (!job) fail('Unknown job', 404);
     return send(200, JSON.stringify(job));
    }
    if (/^jobs\/\d+\/events$/.test(route)) {
     return send(200, JSON.stringify(await db.all('SELECT day,detail FROM events WHERE job=? ORDER BY id DESC', [+route.split('/')[1]])));
    }
    fail('Unknown endpoint', 404);
   }

   if (req.method === 'DELETE') {
    const jobDel = route.match(/^jobs\/(\d+)$/);
    const leadDel = route.match(/^agency\/leads\/(\d+)$/);
    if (!jobDel && !leadDel) fail('Unknown endpoint', 404);
    const result = await db.tx(() => jobDel ? deleteJob(Number(jobDel[1])) : leads.remove(Number(leadDel[1])));
    return send(200, JSON.stringify(result));
   }

   if (req.method === 'PATCH') {
    const jobPatch = route.match(/^jobs\/(\d+)$/);
    if (!jobPatch) fail('Unknown endpoint', 404);
    const { p } = await readJson(req);
    const response = await db.tx(async () => JSON.stringify(await updateJob(Number(jobPatch[1]), p)));
    return send(200, response);
   }

   const stageMatch = route.match(/^jobs\/(\d+)\/stage$/);
   if (req.method !== 'POST' || (!['agency/leads', 'agency/leads/import', 'saved', 'applications', 'followups'].includes(route) && !stageMatch)) {
    fail('Unknown endpoint', 404);
   }

   const { raw, p } = await readJson(req, route === 'agency/leads/import' ? 200000 : 20000);
   const response = await db.tx(async () => {
    const k = req.headers['idempotency-key'];
    const old = k && await db.get('SELECT * FROM retries WHERE k=?', [k]);
    if (old && old.payload !== route + raw) fail('Key already used', 409);
    const resStr = old
     ? old.response
     : JSON.stringify(
        route === 'agency/leads'
         ? await leads.write(route, p)
         : route === 'agency/leads/import'
          ? await leads.importBatch(p.leads)
          : stageMatch
           ? await setJobStage(Number(stageMatch[1]), p)
           : await write(route, p)
       );
    if (k && !old) await db.run('INSERT INTO retries(k,payload,response) VALUES(?,?,?)', [k, route + raw, resStr]);
    return resStr;
   });
   send(200, response);
  } catch (e) {
   send(e.status || 500, JSON.stringify({ error: e.status ? e.message : 'Request failed' }));
  }
 }).listen(port, host, () => console.log('Mamius CRM listening on ' + host + ':' + port + ' (storage: ' + (db.kind === 'postgres' ? 'supabase' : 'sqlite') + ')'));
}

start().catch(err => {
 console.error('Failed to start Mamius CRM:', err.message);
 process.exit(1);
});
