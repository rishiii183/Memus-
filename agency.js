const { wrapSqlite } = require('./db');

const stages = ['Prospect','Contacted','Replied','Meeting','Proposal','Client'];
const repliedStages = new Set(['Replied','Meeting','Proposal','Client']);
const validDate = d => /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d;
const normLead = row => row ? ({
 ...row,
 id: Number(row.id),
 due: row.due || '',
 last_contact: row.last_contact || '',
 account: row.account || '',
 replied: row.replied || 'No',
 step: row.step || '',
 version: Number(row.version || 1)
}) : null;

function ensureDb(input) {
 if (input && typeof input.get === 'function' && typeof input.all === 'function') return input;
 return wrapSqlite(input);
}

function agency(rawDb, fail, today) {
 const db = ensureDb(rawDb);
 const record = (id, detail) => db.run('INSERT INTO lead_history(lead,day,detail) VALUES(?,?,?)', [id, today(), detail]);

 return {
  async init() {
   if (db.kind === 'sqlite') await db.initSchema();
  },
  async read(route) {
   if (route === 'agency/leads') {
    return (await db.all('SELECT * FROM leads ORDER BY id DESC')).map(normLead);
   }
   const m = route.match(/^agency\/leads\/(\d+)$/);
   if (!m) fail('Unknown endpoint', 404);
   const lead = normLead(await db.get('SELECT * FROM leads WHERE id=?', [Number(m[1])]));
   if (!lead) fail('Lead not found', 404);
   const history = await db.all('SELECT day,detail FROM lead_history WHERE lead=? ORDER BY id DESC', [lead.id]);
   return { ...lead, history };
  },
  async write(route, p) {
   if (route !== 'agency/leads') fail('Unknown endpoint', 404);
   const lead = p.id ? await this.read('agency/leads/' + p.id) : null;
   if (lead && p.version !== lead.version) fail('This lead has changed. Reopen it before saving.', 409);
   const defaults = { stage: 'Prospect', replied: 'No' };
   const fields = ['name','contact','channel','owner','stage','due','task','account','last_contact','replied','step','note'];
   const values = fields.map(k => {
    const v = p[k] ?? (lead?.[k] ?? (defaults[k] || ''));
    if (typeof v !== 'string' || v.length > 3000) fail('Invalid ' + k);
    return v.trim();
   });
   const map = Object.fromEntries(fields.map((k, i) => [k, values[i]]));
   if (!map.name || !stages.includes(map.stage)) fail('Enter a name and valid stage.');
   if (map.due && !validDate(map.due)) fail('Invalid follow-up date.');
   if (map.last_contact && !validDate(map.last_contact)) fail('Invalid last contact date.');
   if (!['Yes','No'].includes(map.replied)) fail('Invalid reply status.');
   const stageChanged = !lead || lead.stage !== map.stage;
   if (stageChanged && repliedStages.has(map.stage) && map.replied === 'No') map.replied = 'Yes';
   if (stageChanged && map.stage === 'Contacted' && !map.last_contact) map.last_contact = today();
   const colsToSave = ['name','contact','channel','owner','stage','due','task','account','last_contact','replied','step'];
   const rowVals = colsToSave.map(k => (k === 'due' || k === 'last_contact') ? (map[k] || null) : map[k]);
   let id = lead?.id;
   if (lead) {
    await db.run(`UPDATE leads SET ${colsToSave.map(k => k + '=?').join(',')},version=version+1 WHERE id=?`, [...rowVals, id]);
    if (map.stage !== lead.stage) await record(id, lead.stage + ' → ' + map.stage);
    if (map.replied !== lead.replied) await record(id, map.replied === 'Yes' ? 'Reply logged' : 'Reply status reset');
    if (map.due !== lead.due || map.task !== lead.task) await record(id, map.due ? 'Follow-up scheduled for ' + map.due + (map.task ? ' · ' + map.task : '') : 'Follow-up cleared');
    if (map.step !== lead.step && map.step) await record(id, 'Sequence: ' + map.step);
   } else {
    id = await db.insert(`INSERT INTO leads(${colsToSave.join(',')}) VALUES(${colsToSave.map(() => '?').join(',')})`, rowVals);
    await record(id, map.stage + ' added');
    if (map.due) await record(id, 'Follow-up scheduled for ' + map.due + (map.task ? ' · ' + map.task : ''));
   }
   if (map.note) await record(id, map.note);
   return { id };
  },
  async remove(id) {
   const lead = await db.get('SELECT id FROM leads WHERE id=?', [id]);
   if (!lead) fail('Lead not found', 404);
   await db.run('DELETE FROM lead_history WHERE lead=?', [id]);
   await db.run('DELETE FROM leads WHERE id=?', [id]);
   return { deleted: true, id };
  },
  async importBatch(items) {
   if (!Array.isArray(items) || !items.length || items.length > 200) fail('Provide 1–200 leads to import.');
   const existing = await db.all('SELECT name,contact FROM leads');
   const seen = new Set(existing.map(r => r.name.trim().toLowerCase() + '\0' + r.contact.trim().toLowerCase()));
   const stageMap = new Map(stages.map(s => [s.toLowerCase(), s]));
   const ids = [];
   let created = 0, skipped = 0;
   for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(`Row ${i + 1}: invalid lead object.`);
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name) fail(`Row ${i + 1}: enter a prospect or company name.`);
    const contact = typeof raw.contact === 'string' ? raw.contact.trim() : '';
    const key = name.toLowerCase() + '\0' + contact.toLowerCase();
    if (seen.has(key)) { skipped++; continue; }
    seen.add(key);
    const stageRaw = typeof raw.stage === 'string' ? raw.stage.trim() : '';
    const stage = stageRaw ? (stageMap.get(stageRaw.toLowerCase()) || fail(`Row ${i + 1}: invalid stage "${stageRaw}".`)) : 'Prospect';
    const repliedRaw = typeof raw.replied === 'string' ? raw.replied.trim().toLowerCase() : '';
    const replied = ['yes','true','1','y'].includes(repliedRaw) ? 'Yes' : (repliedRaw === '' || ['no','false','0','n'].includes(repliedRaw)) ? 'No' : fail(`Row ${i + 1}: invalid reply status "${raw.replied}".`);
    const payload = { ...raw, name, contact, stage, replied };
    delete payload.id;
    delete payload.version;
    try {
     ids.push((await this.write('agency/leads', payload)).id);
     created++;
    } catch (e) {
     fail(`Row ${i + 1} (${name}): ${e.message}`, e.status || 400);
    }
   }
   return { created, skipped, ids };
  }
 };
}

module.exports = { agency };
