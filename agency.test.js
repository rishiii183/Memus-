const {test} = require('node:test');
const assert = require('node:assert/strict');
const {DatabaseSync} = require('node:sqlite');
const {agency} = require('./agency');

function fail(message, status = 400) {
 const err = Error(message);
 err.status = status;
 throw err;
}

test('Agency prospect-to-client flow, follow-up actions, and history', async () => {
 const raw = new DatabaseSync(':memory:');
 let day = '2026-12-21';
 const leads = agency(raw, fail, () => day);
 await leads.init();

 const created = await leads.write('agency/leads', {
  name: 'Northstar Studio',
  contact: '@northstar',
  channel: 'Instagram',
  account: '@mamius.design',
  owner: 'Mamius',
  stage: 'Prospect',
  due: '2026-12-21',
  task: 'Send intro DM',
  step: 'Step 1 · Intro',
  note: 'Found on Instagram reel'
 });
 assert.equal(created.id, 1);

 let lead = await leads.read('agency/leads/1');
 assert.equal(lead.stage, 'Prospect');
 assert.equal(lead.replied, 'No');
 assert.equal(lead.account, '@mamius.design');
 assert.equal(lead.step, 'Step 1 · Intro');
 assert.equal(lead.version, 1);

 // Move to Contacted -> auto-sets last_contact
 await leads.write('agency/leads', {
  id: 1,
  version: 1,
  stage: 'Contacted',
  due: '2026-12-22',
  task: 'Follow up on DM',
  step: 'Step 2 · Bump'
 });
 lead = await leads.read('agency/leads/1');
 assert.equal(lead.stage, 'Contacted');
 assert.equal(lead.last_contact, '2026-12-21');
 assert.equal(lead.version, 2);

 // Stale version triggers 409 conflict
 await assert.rejects(
  () => leads.write('agency/leads', {id: 1, version: 1, stage: 'Replied'}),
  err => err.status === 409
 );

 // Move to Replied -> auto-sets replied = 'Yes'
 day = '2026-12-22';
 await leads.write('agency/leads', {
  id: 1,
  version: 2,
  stage: 'Replied',
  due: '',
  task: '',
  note: 'Asked for portfolio deck'
 });
 lead = await leads.read('agency/leads/1');
 assert.equal(lead.stage, 'Replied');
 assert.equal(lead.replied, 'Yes');
 assert.equal(lead.due, '');

 // Advance through Meeting -> Proposal -> Client
 await leads.write('agency/leads', {id: 1, version: 3, stage: 'Meeting', due: '2026-12-24', task: 'Discovery call'});
 await leads.write('agency/leads', {id: 1, version: 4, stage: 'Proposal', due: '2026-12-26', task: 'Send retainer proposal'});
 await leads.write('agency/leads', {id: 1, version: 5, stage: 'Client', due: '', task: '', note: 'Signed monthly retainer'});

 lead = await leads.read('agency/leads/1');
 assert.equal(lead.stage, 'Client');
 assert.equal(lead.replied, 'Yes');
 assert.ok(lead.history.some(h => h.detail === 'Proposal → Client'));
 assert.ok(lead.history.some(h => h.detail === 'Signed monthly retainer'));
 raw.close();
});

test('Agency migrates legacy leads table without losing rows', async () => {
 const raw = new DatabaseSync(':memory:');
 raw.exec(`CREATE TABLE leads(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL, channel TEXT NOT NULL,
  owner TEXT NOT NULL, stage TEXT NOT NULL, due TEXT NOT NULL, task TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1);
  INSERT INTO leads(name, contact, channel, owner, stage, due, task)
  VALUES('Legacy Co', 'hi@legacy.co', 'Email', 'Mamius', 'Contacted', '2026-12-25', 'Check in');`);

 const leads = agency(raw, fail, () => '2026-12-21');
 await leads.init();
 const rows = await leads.read('agency/leads');
 assert.equal(rows.length, 1);
 assert.equal(rows[0].account, '');
 assert.equal(rows[0].replied, 'No');
 assert.equal(rows[0].last_contact, '');
 assert.equal(rows[0].step, '');

 // Invalid dates are rejected
 await assert.rejects(
  () => leads.write('agency/leads', {id: 1, version: 1, last_contact: '2026-02-30'}),
  err => err.status === 400
 );

 // Delete removes lead and its history; missing lead throws 404
 assert.deepEqual(await leads.remove(1), {deleted: true, id: 1});
 assert.equal((await leads.read('agency/leads')).length, 0);
 assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM lead_history').get().n, 0);
 await assert.rejects(() => leads.remove(1), err => err.status === 404);
 raw.close();
});

test('Agency bulk import normalizes stages, skips duplicates, and rejects bad rows', async () => {
 const raw = new DatabaseSync(':memory:');
 const leads = agency(raw, fail, () => '2026-12-21');
 await leads.init();
 await leads.write('agency/leads', {name: 'Existing Studio', contact: '@existing', channel: 'Instagram'});

 const res = await leads.importBatch([
  {name: 'Existing Studio', contact: '@existing', channel: 'Instagram'},
  {name: 'New Alpha', contact: 'alpha@co.test', channel: 'Email', stage: 'replied', due: '2026-12-24', task: 'Send deck'},
  {name: 'new alpha', contact: 'ALPHA@CO.TEST', channel: 'Email'},
  {name: 'Orbit Media', channel: 'LinkedIn', replied: 'yes'}
 ]);
 assert.equal(res.created, 2);
 assert.equal(res.skipped, 2);
 assert.equal((await leads.read('agency/leads')).length, 3);

 const alpha = (await leads.read('agency/leads')).find(l => l.name === 'New Alpha');
 assert.equal(alpha.stage, 'Replied');
 assert.equal(alpha.replied, 'Yes');

 await assert.rejects(
  () => leads.importBatch([{name: 'Bad Date Co', due: '2026-13-01'}]),
  err => err.status === 400 && err.message.includes('Row 1')
 );
 await assert.rejects(() => leads.importBatch([]), err => err.status === 400);
 raw.close();
});
