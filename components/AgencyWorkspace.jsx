'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Upload, Send, Bookmark, Clock3, Inbox } from 'lucide-react';
import { TopNav } from './TopNav';
import { Spotlight } from './Spotlight';
import { apiRequest } from '@/lib/api';

const STAGES = ['Prospect', 'Contacted', 'Replied', 'Meeting', 'Proposal', 'Client'];
const STAGE_LOOKUP = new Map(STAGES.map(s => [s.toLowerCase(), s]));
const HEADER_ALIAS = {
  name: 'name', company: 'name', prospect: 'name', lead: 'name', organization: 'name', brand: 'name',
  contact: 'contact', email: 'contact', handle: 'contact', profile: 'contact', url: 'contact', link: 'contact', phone: 'contact',
  channel: 'channel', platform: 'channel', source: 'channel',
  account: 'account', 'outreach account': 'account', sender: 'account',
  owner: 'owner', assignee: 'owner',
  stage: 'stage', status: 'stage',
  due: 'due', 'follow-up': 'due', 'follow up': 'due', followup: 'due', 'follow-up date': 'due', 'follow up date': 'due',
  task: 'task', 'next action': 'task', 'next step': 'task', todo: 'task', 'to-do': 'task',
  note: 'note', notes: 'note', comment: 'note',
  step: 'step', sequence: 'step', 'sequence step': 'step',
  last_contact: 'last_contact', 'last contact': 'last_contact', 'last contacted': 'last_contact',
  replied: 'replied', reply: 'replied'
};
const POS_ORDER = ['name', 'contact', 'channel', 'account', 'owner', 'stage', 'due', 'task', 'note'];

const getDate = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString('en-CA');
};

const nextDay = base => {
  const d = new Date(Math.max(Date.parse((base || getDate()) + 'T12:00:00'), Date.now()));
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString('en-CA');
};

const validDateStr = d =>
  /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

function parseDelimited(text, delim) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuote) {
      if (ch === '"' && next === '"') { cell += '"'; i++; }
      else if (ch === '"') inQuote = false;
      else cell += ch;
    } else {
      if (ch === '"' && !cell) inQuote = true;
      else if (ch === delim) { row.push(cell.trim()); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && next === '\n') i++;
        row.push(cell.trim());
        cell = '';
        if (row.some(Boolean)) rows.push(row);
        row = [];
      } else cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

const EMPTY_LEAD = {
  name: '', contact: '', channel: '', account: '', owner: '',
  last_contact: '', stage: 'Prospect', replied: 'No', step: '', due: '', task: '', note: ''
};

export function AgencyWorkspace() {
  const [leads, setLeads] = useState([]);
  const [page, setPage] = useState('Pipeline');
  const [filter, setFilter] = useState('All');
  const [channelFilter, setChannelFilter] = useState('All');
  const [stageFilter, setStageFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [todayStr, setTodayStr] = useState('');

  const [leadOpen, setLeadOpen] = useState(false);
  const [current, setCurrent] = useState(null);
  const [form, setForm] = useState(EMPTY_LEAD);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [impText, setImpText] = useState('');
  const [impDefaults, setImpDefaults] = useState({ channel: '', owner: '', account: '', stage: 'Prospect' });
  const [impError, setImpError] = useState('');
  const [impBusy, setImpBusy] = useState(false);

  const leadDialogRef = useRef(null);
  const importDialogRef = useRef(null);
  const statusTimer = useRef(null);

  const showStatus = useCallback(msg => {
    setStatusMsg(msg || '');
    clearTimeout(statusTimer.current);
    if (msg) statusTimer.current = setTimeout(() => setStatusMsg(''), 3500);
  }, []);

  const refresh = useCallback(async () => {
    const data = await apiRequest('agency/leads');
    setLeads(data);
  }, []);

  useEffect(() => {
    setTodayStr(getDate());
    refresh().catch(e => showStatus(e.message));
    return () => clearTimeout(statusTimer.current);
  }, [refresh, showStatus]);

  useEffect(() => {
    const dlg = leadDialogRef.current;
    if (!dlg) return;
    if (leadOpen) { if (!dlg.open) dlg.showModal(); }
    else if (dlg.open) dlg.close();
  }, [leadOpen]);

  useEffect(() => {
    const dlg = importDialogRef.current;
    if (!dlg) return;
    if (importOpen) { if (!dlg.open) dlg.showModal(); }
    else if (dlg.open) dlg.close();
  }, [importOpen]);

  async function openLead(id) {
    setFormError('');
    setConfirmDelete(false);
    try {
      if (id) {
        const data = await apiRequest('agency/leads/' + id);
        setCurrent(data);
        setForm({
          name: data.name || '',
          contact: data.contact || '',
          channel: data.channel || '',
          account: data.account || '',
          owner: data.owner || '',
          last_contact: data.last_contact || '',
          stage: data.stage || 'Prospect',
          replied: data.replied || 'No',
          step: data.step || '',
          due: data.due || '',
          task: data.task || '',
          note: ''
        });
      } else {
        setCurrent(null);
        setForm({ ...EMPTY_LEAD });
      }
      setLeadOpen(true);
    } catch (e) {
      showStatus(e.message);
    }
  }

  async function saveLead(e) {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      await apiRequest('agency/leads', {
        ...form,
        ...(current ? { id: current.id, version: current.version } : {})
      });
      setLeadOpen(false);
      showStatus(current ? 'Lead updated' : 'Prospect added');
      await refresh();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function quickStageUpdate(stage) {
    if (!current) return;
    setSaving(true);
    setFormError('');
    try {
      const note = (form.note || '').trim();
      await apiRequest('agency/leads', {
        id: current.id,
        version: current.version,
        stage,
        replied: 'Yes',
        last_contact: current.last_contact || getDate(),
        ...(note ? { note } : {})
      });
      await refresh();
      await openLead(current.id);
      showStatus(`Moved ${current.name} → ${stage}`);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function quickRowUpdate(lead, mode) {
    try {
      const payload = mode === 'sent'
        ? { id: lead.id, version: lead.version, due: '', task: '', last_contact: getDate(), stage: lead.stage === 'Prospect' ? 'Contacted' : lead.stage, note: 'Follow-up sent' }
        : { id: lead.id, version: lead.version, due: nextDay(lead.due), note: 'Snoozed follow-up' };
      await apiRequest('agency/leads', payload);
      await refresh();
      showStatus(mode === 'sent' ? `Marked follow-up sent for ${lead.name}` : `Snoozed ${lead.name} to ${payload.due}`);
    } catch (err) {
      showStatus(err.message);
    }
  }

  async function deleteLead() {
    if (!current) return;
    setSaving(true);
    setFormError('');
    try {
      await apiRequest('agency/leads/' + current.id, undefined, 'DELETE');
      setLeadOpen(false);
      showStatus(`Deleted ${current.name}`);
      setCurrent(null);
      await refresh();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const parsedImport = useMemo(() => {
    const clean = (impText || '').replace(/^\uFEFF/, '').trim();
    if (!clean) return [];
    const firstLine = clean.split(/\r?\n/, 1)[0] || '';
    const delim = firstLine.includes('\t') ? '\t' : ',';
    const rawRows = parseDelimited(clean, delim);
    if (!rawRows.length) return [];
    const firstMapped = rawRows[0].map(h => HEADER_ALIAS[h.toLowerCase().trim()] || null);
    const hasHeader =
      firstMapped.filter(Boolean).length >= 1 &&
      firstMapped.includes('name') &&
      (rawRows.length > 1 || rawRows[0].length > 1 || /^(name|company|prospect|lead)$/i.test(rawRows[0][0]));
    const cols = hasHeader ? firstMapped : POS_ORDER;
    const dataRows = hasHeader ? rawRows.slice(1) : rawRows;
    const existing = new Set(leads.map(l => (l.name || '').trim().toLowerCase() + '\0' + (l.contact || '').trim().toLowerCase()));
    const seenBatch = new Set();

    return dataRows.map((cells, idx) => {
      const obj = {};
      cols.forEach((k, i) => { if (k) obj[k] = (cells[i] || '').trim(); });
      const item = {
        name: obj.name || '',
        contact: obj.contact || '',
        channel: obj.channel || impDefaults.channel.trim(),
        account: obj.account || impDefaults.account.trim(),
        owner: obj.owner || impDefaults.owner.trim(),
        stage: obj.stage ? STAGE_LOOKUP.get(obj.stage.toLowerCase()) || '' : impDefaults.stage,
        due: obj.due || '',
        task: obj.task || '',
        note: obj.note || '',
        step: obj.step || '',
        last_contact: obj.last_contact || '',
        replied: obj.replied || ''
      };
      let status = 'new';
      let reason = '';
      const key = item.name.toLowerCase() + '\0' + item.contact.toLowerCase();
      if (!item.name) { status = 'error'; reason = 'Missing name'; }
      else if (obj.stage && !item.stage) { status = 'error'; reason = `Invalid stage "${obj.stage}"`; }
      else if (item.due && !validDateStr(item.due)) { status = 'error'; reason = `Invalid date "${item.due}"`; }
      else if (item.last_contact && !validDateStr(item.last_contact)) { status = 'error'; reason = `Invalid last contact "${obj.last_contact}"`; }
      else if (existing.has(key) || seenBatch.has(key)) { status = 'dup'; reason = existing.has(key) ? 'Already exists' : 'Duplicate in paste'; }
      else seenBatch.add(key);
      return { rowNum: idx + (hasHeader ? 2 : 1), item, status, reason };
    });
  }, [impText, impDefaults, leads]);

  async function submitBulkImport() {
    const ready = parsedImport.filter(r => r.status === 'new').map(r => r.item);
    if (!ready.length) return;
    setImpBusy(true);
    setImpError('');
    try {
      const s = await apiRequest('agency/leads/import', { leads: ready });
      setImportOpen(false);
      setImpText('');
      await refresh();
      showStatus(`${s.created} imported · ${s.skipped} duplicate${s.skipped === 1 ? '' : 's'} skipped`);
    } catch (err) {
      setImpError(err.message);
    } finally {
      setImpBusy(false);
    }
  }

  const today = todayStr || getDate();
  const queue = page === 'Follow-ups';
  const clients = page === 'Clients';
  const prospects = leads.filter(l => l.stage !== 'Client');
  const dueCount = leads.filter(l => l.due && l.due <= today).length;

  const channels = useMemo(
    () => [...new Set(leads.filter(l => l.due).map(l => l.channel).filter(Boolean))].sort(),
    [leads]
  );
  const effectiveChannel = channelFilter !== 'All' && !channels.includes(channelFilter) ? 'All' : channelFilter;

  const filteredRows = useMemo(() => {
    const q = search.toLowerCase().trim();
    const list = leads.filter(l => {
      if (queue && !l.due) return false;
      if (clients && l.stage !== 'Client') return false;
      if (!queue && !clients && l.stage === 'Client') return false;
      if (filter !== 'All') {
        if (queue) {
          if (filter === 'Due' && !(l.due <= today)) return false;
          if (filter === 'Upcoming' && !(l.due > today)) return false;
        } else if (l.stage !== filter) return false;
      }
      if (queue && effectiveChannel !== 'All' && l.channel !== effectiveChannel) return false;
      if (queue && stageFilter !== 'All' && l.stage !== stageFilter) return false;
      return [l.name, l.owner, l.channel, l.contact, l.account, l.step, l.task].some(v => (v || '').toLowerCase().includes(q));
    });
    if (queue) list.sort((a, b) => a.due.localeCompare(b.due));
    return list;
  }, [leads, queue, clients, filter, today, effectiveChannel, stageFilter, search]);

  const tabList = queue ? ['All', 'Due', 'Upcoming'] : clients ? [] : ['All', ...STAGES.slice(0, -1)];
  const readyImport = parsedImport.filter(r => r.status === 'new');
  const dupImport = parsedImport.filter(r => r.status === 'dup');
  const errImport = parsedImport.filter(r => r.status === 'error');
  const emptyFiltered = Boolean(search.trim() || filter !== 'All' || effectiveChannel !== 'All' || stageFilter !== 'All');

  return (
    <div className="agency-page">
      <TopNav
        workspace="agency"
        activePage={page}
        onSelectPage={next => {
          setPage(next);
          setFilter('All');
          setChannelFilter('All');
          setStageFilter('All');
          setSearch('');
        }}
      />
      <main>
        <section>
          <div className="heading agency-heading">
            <div id="light" aria-hidden="true">
              <Spotlight className="hero-spotlight" fill="#9be7d8" />
            </div>
            <div className="art" aria-hidden="true"><b /><b /><b /><b /></div>
            <div className="hero-copy">
              <div className="eyebrow"><i /> AGENCY WORKSPACE</div>
              <h1>{queue ? 'Follow-up queue' : clients ? 'Client relationships' : 'Prospect pipeline'}</h1>
              <p>
                {queue
                  ? 'Filter by channel or stage, snooze reminders, or mark outreach sent.'
                  : clients
                    ? 'Keep client contacts, outreach history, and next steps together.'
                    : 'Manage outreach, conversations, and client relationships.'}
              </p>
              <div className="hero-actions">
                <button type="button" className="primary" onClick={() => openLead(null)}>
                  <Plus aria-hidden="true" size={15} strokeWidth={1.8} /> Add prospect
                </button>
                <button type="button" className="mail-button" onClick={() => { setImpError(''); setImportOpen(true); }}>
                  <Upload aria-hidden="true" size={15} strokeWidth={1.8} /> Bulk import
                </button>
              </div>
            </div>
          </div>

          <div id="metrics">
            {[
              { label: 'Active prospects', count: prospects.length, sub: 'In active pipeline', target: 'Pipeline', Icon: Send },
              { label: 'Clients', count: leads.length - prospects.length, sub: 'Won relationships', target: 'Clients', Icon: Bookmark },
              { label: 'Follow-ups due', count: dueCount, sub: 'Today and overdue', target: 'Follow-ups', Icon: Clock3 }
            ].map(({ label, count, sub, target, Icon }) => (
              <button
                key={label}
                type="button"
                className="metric"
                onClick={() => {
                  setPage(target);
                  setFilter(target === 'Follow-ups' ? 'Due' : 'All');
                  setChannelFilter('All');
                  setStageFilter('All');
                  setSearch('');
                }}
              >
                <span className="symbol"><Icon aria-hidden="true" size={18} strokeWidth={1.7} /></span>
                <label>{label}</label>
                <b>{count}</b>
                <small>{sub}</small>
              </button>
            ))}
          </div>

          <div className="panel">
            <div className="panelhead">
              <h2>{queue ? 'Scheduled follow-ups' : clients ? 'Client directory' : 'All prospects'}</h2>
              <div className="panel-controls">
                {queue && (
                  <div className="queue-filters">
                    <select aria-label="Filter by channel" value={effectiveChannel} onChange={e => setChannelFilter(e.target.value)}>
                      <option value="All">All channels</option>
                      {channels.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <select aria-label="Filter by stage" value={stageFilter} onChange={e => setStageFilter(e.target.value)}>
                      <option value="All">All stages</option>
                      {STAGES.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                )}
                <input
                  id="search"
                  aria-label="Search leads"
                  placeholder="Search leads…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </div>
            </div>

            {tabList.length > 0 && (
              <div id="tabs">
                {tabList.map(t => (
                  <button key={t} type="button" className={t === filter ? 'active' : ''} onClick={() => setFilter(t)}>
                    {t}
                  </button>
                ))}
              </div>
            )}

            <div id="lead-list">
              {filteredRows.length > 0 ? (
                queue ? (
                  <>
                    <div className="agency-row agency-cols agency-queue">
                      <span>Relationship</span><span>Stage</span><span>Channel</span><span>Next follow-up</span><span>Actions</span>
                    </div>
                    {filteredRows.map(l => (
                      <div key={l.id} className="agency-row agency-queue">
                        <button type="button" className="agency-lead-btn" onClick={() => openLead(l.id)}>
                          <strong>{l.name}</strong>
                          <small>{[l.contact, l.owner, l.replied === 'Yes' ? 'Replied' : 'No reply'].filter(Boolean).join(' · ')}</small>
                        </button>
                        <span className="badge">{l.stage}</span>
                        <span>{l.channel || '—'}<small>{l.account || l.step}</small></span>
                        <span className={l.due < today ? 'late' : ''}>{l.due}<small>{l.task || 'Follow up'}</small></span>
                        <span className="row-actions">
                          <button type="button" className="secondary" onClick={() => quickRowUpdate(l, 'snooze')}>Snooze</button>
                          <button type="button" className="secondary" onClick={() => quickRowUpdate(l, 'sent')}>Mark sent</button>
                        </span>
                      </div>
                    ))}
                  </>
                ) : (
                  <>
                    <div className="agency-row agency-cols">
                      <span>Relationship</span><span>Stage</span><span>Owner</span><span>Next follow-up</span>
                    </div>
                    {filteredRows.map(l => (
                      <button key={l.id} type="button" className="agency-row" onClick={() => openLead(l.id)}>
                        <span>
                          <strong>{l.name}</strong>
                          <small>{[l.channel, l.contact, l.replied === 'Yes' ? 'Replied' : ''].filter(Boolean).join(' · ')}</small>
                        </span>
                        <span className="badge">{l.stage}</span>
                        <span>{l.owner || 'Unassigned'}<small>{l.account}</small></span>
                        <span className={l.due && l.due < today ? 'late' : ''}>{l.due || '—'}<small>{l.task || l.step}</small></span>
                      </button>
                    ))}
                  </>
                )
              ) : (
                <div className="empty">
                  <i><Inbox aria-hidden="true" size={20} strokeWidth={1.65} /></i>
                  <h3>{emptyFiltered ? 'No matching records' : queue ? 'No scheduled follow-ups' : clients ? 'No clients yet' : 'Add your first prospect'}</h3>
                  <p>
                    {emptyFiltered
                      ? 'Try a different search or filter.'
                      : queue
                        ? 'Set a follow-up date in a lead’s details.'
                        : clients
                          ? 'Move a prospect to Client to see the relationship here.'
                          : 'Start with a name, or use Bulk import to paste a list or CSV.'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>
      </main>

      <dialog
        ref={leadDialogRef}
        className="lead-panel"
        aria-labelledby="lead-title"
        onCancel={e => { e.preventDefault(); setLeadOpen(false); }}
      >
        <div className="dialoghead">
          <h2 id="lead-title">{current?.name || 'Add prospect'}</h2>
          <button type="button" id="close" aria-label="Close" onClick={() => setLeadOpen(false)}>×</button>
        </div>

        {current && (
          <div className="quick-stage-bar">
            <button type="button" className="quick-stage" disabled={saving || current.stage === 'Replied'} onClick={() => quickStageUpdate('Replied')}>Mark Replied</button>
            <button type="button" className="quick-stage" disabled={saving || current.stage === 'Meeting'} onClick={() => quickStageUpdate('Meeting')}>Book Meeting</button>
            <button type="button" className="quick-stage is-win" disabled={saving || current.stage === 'Client'} onClick={() => quickStageUpdate('Client')}>Won Client</button>
          </div>
        )}

        <form onSubmit={saveLead}>
          <div id="fields">
            <label>Prospect or company name<input required maxLength={3000} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></label>
            <label>Contact or profile link<input maxLength={3000} value={form.contact} onChange={e => setForm(f => ({ ...f, contact: e.target.value }))} /></label>
            <div className="lead-pair">
              <label>Outreach channel<input maxLength={3000} value={form.channel} onChange={e => setForm(f => ({ ...f, channel: e.target.value }))} /></label>
              <label>Outreach account<input maxLength={3000} value={form.account} onChange={e => setForm(f => ({ ...f, account: e.target.value }))} /></label>
            </div>
            <div className="lead-pair">
              <label>Owner<input maxLength={3000} value={form.owner} onChange={e => setForm(f => ({ ...f, owner: e.target.value }))} /></label>
              <label>Last contacted<input type="date" value={form.last_contact} onChange={e => setForm(f => ({ ...f, last_contact: e.target.value }))} /></label>
            </div>
            <div className="lead-pair">
              <label>Pipeline stage
                <select value={form.stage} onChange={e => setForm(f => ({ ...f, stage: e.target.value }))}>
                  {STAGES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label>Reply status
                <select value={form.replied} onChange={e => setForm(f => ({ ...f, replied: e.target.value }))}>
                  <option value="No">No reply yet</option>
                  <option value="Yes">Replied</option>
                </select>
              </label>
            </div>
            <div className="lead-pair">
              <label>Sequence step<input maxLength={3000} value={form.step} onChange={e => setForm(f => ({ ...f, step: e.target.value }))} /></label>
              <label>Follow-up date<input type="date" value={form.due} onChange={e => setForm(f => ({ ...f, due: e.target.value }))} /></label>
            </div>
            <label>Next action / to-do<input maxLength={3000} value={form.task} onChange={e => setForm(f => ({ ...f, task: e.target.value }))} /></label>
            {current?.due && (
              <div className="queue-actions">
                <button type="button" className="secondary" onClick={() => setForm(f => ({ ...f, due: nextDay(f.due) }))}>Snooze 1 day</button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    setForm(f => ({
                      ...f,
                      due: '',
                      task: '',
                      last_contact: getDate(),
                      stage: f.stage === 'Prospect' ? 'Contacted' : f.stage,
                      note: f.note.includes('Follow-up sent') ? f.note : ['Follow-up sent', f.note].filter(Boolean).join(' · ')
                    }))
                  }
                >
                  Mark sent
                </button>
              </div>
            )}
            <label>Activity note<textarea rows={2} maxLength={3000} placeholder="Add outreach note or reply summary…" value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} /></label>
          </div>
          <p id="error" role="alert">{formError}</p>
          <button id="submit" className="primary" disabled={saving}>{current ? 'Save changes' : 'Add prospect'}</button>
        </form>

        {current && (
          <div>
            {confirmDelete ? (
              <div className="confirm-delete">
                <span>Delete <strong>{current.name}</strong> and its history?</span>
                <div>
                  <button type="button" className="secondary" onClick={() => setConfirmDelete(false)}>Cancel</button>
                  <button type="button" className="danger-solid" disabled={saving} onClick={deleteLead}>Confirm delete</button>
                </div>
              </div>
            ) : (
              <div className="panel-actions">
                <button type="button" className="danger" onClick={() => setConfirmDelete(true)}>Delete lead</button>
              </div>
            )}
          </div>
        )}

        {current && (
          <div id="history">
            <h3>Activity history</h3>
            {(current.history || []).map((ev, i) => (
              <div key={i} className="lead-event">
                <small>{ev.day}</small>
                <p>{ev.detail}</p>
              </div>
            ))}
          </div>
        )}
      </dialog>

      <dialog
        ref={importDialogRef}
        className="gmail-dialog"
        aria-labelledby="import-title"
        onCancel={e => { e.preventDefault(); setImportOpen(false); }}
      >
        <div className="dialoghead">
          <h2 id="import-title">Bulk import prospects</h2>
          <button type="button" className="mail-close" aria-label="Close" onClick={() => setImportOpen(false)}>×</button>
        </div>
        <div className="mail-body">
          <p className="muted import-hint">
            Paste one prospect per line, CSV, or rows from Sheets/Excel. Optional header columns:{' '}
            <code>name, contact, channel, account, owner, stage, due, task, note</code> (also supports <code>step</code>, <code>last_contact</code>, <code>replied</code>).
          </p>
          <div className="lead-pair import-defaults">
            <label>Default channel<input placeholder="Instagram, Email, LinkedIn…" value={impDefaults.channel} onChange={e => setImpDefaults(d => ({ ...d, channel: e.target.value }))} /></label>
            <label>Default owner<input placeholder="Mamius" value={impDefaults.owner} onChange={e => setImpDefaults(d => ({ ...d, owner: e.target.value }))} /></label>
          </div>
          <div className="lead-pair import-defaults">
            <label>Default account<input placeholder="@mamius.studio" value={impDefaults.account} onChange={e => setImpDefaults(d => ({ ...d, account: e.target.value }))} /></label>
            <label>Default stage
              <select value={impDefaults.stage} onChange={e => setImpDefaults(d => ({ ...d, stage: e.target.value }))}>
                {STAGES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </div>
          <label>
            Upload CSV / TSV file (optional)
            <input
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
              onChange={async e => {
                const file = e.target.files?.[0];
                if (file) setImpText(await file.text());
              }}
            />
          </label>
          <label>
            Paste leads
            <textarea
              rows={6}
              placeholder={'Northstar Studio, @northstar, Instagram\nPixel Craft, founder@pixelcraft.co, Email\nOrbit Media'}
              value={impText}
              onChange={e => setImpText(e.target.value)}
            />
          </label>
          {parsedImport.length > 0 && (
            <div>
              <div className="imp-summary">
                <strong>{readyImport.length} ready</strong>
                <span>{dupImport.length} duplicate{dupImport.length === 1 ? '' : 's'}</span>
                <span>{errImport.length} invalid</span>
              </div>
              <div className="imp-list">
                {parsedImport.slice(0, 12).map((r, i) => (
                  <div key={i} className={`imp-row imp-${r.status}`}>
                    <span>
                      <strong>{r.item.name || '—'}</strong>
                      <small>{[r.item.contact, r.item.channel, r.item.stage].filter(Boolean).join(' · ')}</small>
                    </span>
                    <span className={`badge ${r.status === 'error' ? 'badge-rejected' : r.status === 'dup' ? 'badge-withdrawn' : 'badge-saved'}`}>
                      {r.status === 'new' ? 'Ready' : r.reason}
                    </span>
                  </div>
                ))}
              </div>
              {parsedImport.length > 12 && <p className="muted imp-more">+{parsedImport.length - 12} more rows</p>}
            </div>
          )}
          <p id="import-error" role="alert">{impError}</p>
          <div className="import-footer">
            <button type="button" className="secondary" onClick={() => setImportOpen(false)}>Cancel</button>
            <button type="button" className="primary" disabled={!readyImport.length || impBusy} onClick={submitBulkImport}>
              {readyImport.length ? `Import ${readyImport.length} prospect${readyImport.length === 1 ? '' : 's'}` : 'Import prospects'}
            </button>
          </div>
        </div>
      </dialog>

      <p id="agency-status" role="status">{statusMsg}</p>
    </div>
  );
}
