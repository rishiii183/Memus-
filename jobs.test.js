const {test} = require('node:test');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {once} = require('node:events');

async function startServer(dbFile, port) {
 const proc = spawn(process.execPath, ['server.js'], {
  cwd: __dirname,
  env: {...process.env, CRM_DB: dbFile, PORT: String(port)},
  stdio: ['ignore', 'pipe', 'pipe']
 });
 await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(Error('Server start timeout')), 5000);
  proc.stdout.once('data', () => { clearTimeout(timer); resolve(); });
  proc.once('exit', code => { clearTimeout(timer); reject(Error('Server exited ' + code)); });
 });
 return proc;
}

test('Jobs MVP 1 full lifecycle: save, in_progress, apply, stage, patch, filter, followup, delete', async () => {
 const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mamius-jobs-'));
 const dbFile = path.join(tmpDir, 'test.sqlite');
 const port = 4275;
 const base = `http://127.0.0.1:${port}`;
 const proc = await startServer(dbFile, port);

 try {
  const req = async (url, method = 'GET', body, headers = {}) => {
   const r = await fetch(base + url, {
    method,
    headers: {...(body !== undefined ? {'Content-Type': 'application/json'} : {}), ...headers},
    body: body !== undefined ? JSON.stringify(body) : undefined
   });
   return {status: r.status, data: await r.json()};
  };

  // 1. Save an opening
  const saved = await req('/api/saved', 'POST', {
   company: 'Razorpay',
   role: 'Product Designer',
   url: 'https://example.org/jobs/rzp-1',
   source: 'Internshala'
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.stage, 'saved');

  // 2. Agent creates an in_progress job directly with a handoff blocker
  const inProg = await req('/api/applications', 'POST', {
   company: 'Cred',
   role: 'UI Intern',
   source: 'Unstop',
   stage: 'in_progress',
   note: 'Needs salary expectation'
  });
  assert.equal(inProg.status, 200);
  assert.equal(inProg.data.stage, 'in_progress');

  const progList = await req('/api/jobs?filter=in_progress&source=Unstop');
  assert.equal(progList.data.length, 1);
  assert.equal(progList.data[0].company, 'Cred');

  // 3. Submit the saved opening (by URL) with idempotency key
  const idemKey = 'apply-rzp-1';
  const body = {
   company: 'Razorpay',
   role: 'Product Designer',
   url: 'https://example.org/jobs/rzp-1',
   via: 'Email',
   to: 'hiring@razorpay.example',
   applied_on: '2026-12-20',
   follow_up_on: '2026-12-21',
   next_action: 'Follow up with recruiter'
  };
  const applied = await req('/api/applications', 'POST', body, {'Idempotency-Key': idemKey});
  assert.equal(applied.status, 200);
  assert.equal(applied.data.id, saved.data.id);
  assert.equal(applied.data.stage, 'applied');

  const retry = await req('/api/applications', 'POST', body, {'Idempotency-Key': idemKey});
  assert.deepEqual(retry.data, applied.data);

  // 4. Advance stage via POST /api/jobs/:id/stage
  const interview = await req(`/api/jobs/${saved.data.id}/stage`, 'POST', {
   stage: 'interview',
   note: 'Portfolio review scheduled',
   follow_up_on: '2026-12-24',
   next_action: 'Prep case studies'
  });
  assert.equal(interview.status, 200);
  assert.equal(interview.data.stage, 'interview');

  // Duplicate POST /api/applications without stage must NOT overwrite interview or applied date
  const dupApp = await req('/api/applications', 'POST', {
   company: 'Razorpay',
   role: 'Product Designer',
   url: 'https://example.org/jobs/rzp-1',
   applied_on: '2026-12-21'
  });
  assert.equal(dupApp.data.stage, 'interview');
  const rzp = await req(`/api/jobs/${saved.data.id}`);
  assert.equal(rzp.data.applied, '2026-12-20');

  // 5. PATCH edit details + duplicate URL conflict check
  const conflict = await req(`/api/jobs/${inProg.data.id}`, 'PATCH', {
   url: 'https://example.org/jobs/rzp-1'
  });
  assert.equal(conflict.status, 409);

  const edited = await req(`/api/jobs/${saved.data.id}`, 'PATCH', {
   company: 'Razorpay India',
   source: 'Naukri',
   note: 'Corrected company name'
  });
  assert.equal(edited.status, 200);
  assert.equal((await req(`/api/jobs/${saved.data.id}`)).data.company, 'Razorpay India');
  assert.equal((await req('/api/jobs?source=Naukri&stage=interview')).data.length, 1);

  // 6. Agency create, bulk import (atomic + dup skip), quick-stage update + DELETE via HTTP
  const lead = await req('/api/agency/leads', 'POST', {
   name: 'Delete Me Studio',
   channel: 'Instagram',
   stage: 'Prospect'
  });
  assert.equal(lead.status, 200);
  const imp = await req('/api/agency/leads/import', 'POST', {
   leads: [
    {name: 'Delete Me Studio', contact: ''},
    {name: 'Bulk One', contact: '@bulkone', channel: 'Instagram', stage: 'Prospect'},
    {name: 'Bulk Two', contact: 'hi@bulktwo.co', channel: 'Email', stage: 'meeting'}
   ]
  });
  assert.equal(imp.status, 200);
  assert.equal(imp.data.created, 2);
  assert.equal(imp.data.skipped, 1);

  // Atomic rollback if a row is invalid in the batch
  const badImp = await req('/api/agency/leads/import', 'POST', {
   leads: [
    {name: 'Should Rollback', channel: 'Email'},
    {name: 'Invalid Row', due: '2026-02-31'}
   ]
  });
  assert.equal(badImp.status, 400);
  assert.equal((await req('/api/agency/leads')).data.some(l => l.name === 'Should Rollback'), false);

  const delLead = await req(`/api/agency/leads/${lead.data.id}`, 'DELETE');
  assert.deepEqual(delLead.data, {deleted: true, id: lead.data.id});
  assert.equal((await req('/api/agency/leads')).data.length, 2);

  // 7. Followup schedule & clear
  const sch = await req('/api/followups', 'POST', {
   id: inProg.data.id,
   note: 'Asked HR for link',
   follow_up_on: '2026-12-21',
   next_action: 'Check reply'
  });
  assert.equal(sch.status, 200);
  assert.equal((await req('/api/jobs?filter=due')).data.some(j => j.id === inProg.data.id), true);
  await req('/api/followups', 'POST', {id: inProg.data.id, note: 'Follow-up sent'});
  assert.equal((await req(`/api/jobs/${inProg.data.id}`)).data.due, null);

  // 8. Delete job (cascades events cleanly)
  const delJob = await req(`/api/jobs/${saved.data.id}`, 'DELETE');
  assert.deepEqual(delJob.data, {deleted: true, id: saved.data.id});
  assert.equal((await req(`/api/jobs/${saved.data.id}`)).status, 404);
  assert.equal((await req(`/api/jobs/${saved.data.id}/events`)).data.length, 0);
  const rootHtml = await (await fetch(base + '/')).text();
  assert.ok(rootHtml.includes('id="log-app"') && rootHtml.includes('id="job-sources"'));
  const agencyHtml = await (await fetch(base + '/agency')).text();
  assert.ok(agencyHtml.includes('id="lead-delete-area"') && agencyHtml.includes('id="light"') && agencyHtml.includes('id="import-dialog"') && agencyHtml.includes('id="lead-quick-actions"'));
 } finally {
  proc.kill();
  await once(proc, 'exit').catch(() => {});
  fs.rmSync(tmpDir, {recursive: true, force: true, maxRetries: 5, retryDelay: 50});
 }
});
