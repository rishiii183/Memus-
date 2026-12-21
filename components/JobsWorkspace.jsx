'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Plus,
  Mail,
  Send,
  PlayCircle,
  Bookmark,
  Clock3,
  ChartNoAxesColumn,
  CalendarDays,
  Inbox
} from 'lucide-react';
import { TopNav } from './TopNav';
import { Spotlight } from './Spotlight';
import { GmailImportModal } from './GmailImportModal';
import { apiRequest } from '@/lib/api';

const STAGES = [
  ['saved', 'Saved'],
  ['in_progress', 'In progress'],
  ['applied', 'Applied'],
  ['interview', 'Interview'],
  ['offer', 'Offer'],
  ['rejected', 'Rejected'],
  ['withdrawn', 'Withdrawn']
];
const STAGE_LABEL = Object.fromEntries(STAGES);
const SUBMITTED = new Set(['applied', 'interview', 'offer', 'rejected', 'withdrawn']);
const TAB_STAGE = {
  Saved: 'saved',
  'In progress': 'in_progress',
  Applied: 'applied',
  Interview: 'interview',
  Offer: 'offer',
  Rejected: 'rejected',
  Withdrawn: 'withdrawn'
};

const day = n => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
};

const nextDay = base => {
  const d = new Date(Math.max(Date.parse((base || day(0)) + 'T12:00:00'), Date.now()));
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString('en-CA');
};

const EMPTY_SAVE = { url: '', company: '', role: '', source: '', follow_up_on: '', next_action: '' };
const EMPTY_LOG = {
  company: '',
  role: '',
  url: '',
  source: '',
  stage: 'applied',
  applied_on: '',
  via: '',
  to: '',
  follow_up_on: '',
  next_action: '',
  note: ''
};

export function JobsWorkspace({ openSaveInitially = false }) {
  const [jobs, setJobs] = useState([]);
  const [view, setView] = useState('Overview');
  const [tab, setTab] = useState('All');
  const [sourceFilter, setSourceFilter] = useState('All');
  const [stageFilter, setStageFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const [todayStr, setTodayStr] = useState('');

  const [gmailOpen, setGmailOpen] = useState(false);
  const [modalMode, setModalMode] = useState(null); // 'save' | 'log' | 'edit' | null
  const [activeJob, setActiveJob] = useState(null);
  const [events, setEvents] = useState([]);
  const [form, setForm] = useState(EMPTY_SAVE);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const dialogRef = useRef(null);
  const toastTimer = useRef(null);

  const toast = useCallback(msg => {
    setToastMsg(msg || '');
    clearTimeout(toastTimer.current);
    if (msg) toastTimer.current = setTimeout(() => setToastMsg(''), 3500);
  }, []);

  const refresh = useCallback(async () => {
    const data = await apiRequest('jobs');
    setJobs(data);
  }, []);

  useEffect(() => {
    setTodayStr(day(0));
    refresh()
      .then(() => {
        if (openSaveInitially) openSaveModal();
        if (window.location.hash === '#gmail') {
          window.history.replaceState(null, '', window.location.pathname);
          setGmailOpen(true);
        }
      })
      .catch(e => toast(e.message));
    return () => clearTimeout(toastTimer.current);
  }, [refresh, openSaveInitially, toast]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (modalMode) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [modalMode]);

  function closeModal() {
    setModalMode(null);
    setActiveJob(null);
    setConfirmDelete(false);
    setFormError('');
  }

  function openSaveModal() {
    setActiveJob(null);
    setEvents([]);
    setConfirmDelete(false);
    setFormError('');
    setForm({ ...EMPTY_SAVE });
    setModalMode('save');
  }

  function openLogModal() {
    setActiveJob(null);
    setEvents([]);
    setConfirmDelete(false);
    setFormError('');
    setForm({ ...EMPTY_LOG, applied_on: day(0) });
    setModalMode('log');
  }

  async function openJob(job) {
    try {
      const ev = await apiRequest('jobs/' + job.id + '/events');
      setActiveJob(job);
      setEvents(ev);
      setConfirmDelete(false);
      setFormError('');
      setForm({
        role: job.role || '',
        company: job.company || '',
        url: job.url || '',
        source: job.source || '',
        stage: job.stage || 'saved',
        applied_on: job.applied || '',
        via: job.via || '',
        recipient: job.recipient || '',
        follow_up_on: job.due || '',
        next_action: job.note || '',
        note: ''
      });
      setModalMode('edit');
    } catch (e) {
      toast(e.message);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      if (modalMode === 'save') {
        await apiRequest('saved', form);
        toast('Opening saved');
      } else if (modalMode === 'log') {
        if (form.stage === 'saved') {
          await apiRequest('saved', {
            company: form.company,
            role: form.role,
            url: form.url,
            source: form.source,
            follow_up_on: form.follow_up_on,
            next_action: form.next_action
          });
          toast('Opening saved');
        } else {
          await apiRequest('applications', form);
          toast((STAGE_LABEL[form.stage] || form.stage) + ' logged');
        }
      } else if (modalMode === 'edit' && activeJob) {
        await apiRequest('jobs/' + activeJob.id, form, 'PATCH');
        toast('Opportunity updated');
      }
      closeModal();
      await refresh();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!activeJob) return;
    setSaving(true);
    setFormError('');
    try {
      await apiRequest('jobs/' + activeJob.id, undefined, 'DELETE');
      toast(`Deleted ${activeJob.company} · ${activeJob.role}`);
      closeModal();
      await refresh();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function quickFollowup(job, mode) {
    try {
      if (mode === 'sent') {
        await apiRequest('followups', { id: job.id, note: 'Follow-up sent' });
        toast(`Marked follow-up sent for ${job.company}`);
      } else {
        const newDue = nextDay(job.due);
        await apiRequest('followups', {
          id: job.id,
          follow_up_on: newDue,
          next_action: job.note || '',
          note: 'Snoozed follow-up to ' + newDue
        });
        toast(`Snoozed ${job.company} to ${newDue}`);
      }
      await refresh();
    } catch (err) {
      toast(err.message);
    }
  }

  const today = todayStr || day(0);
  const yesterday = day(-1);
  const follow = view === 'Follow-ups';

  const metrics = useMemo(() => {
    const isDue = j => j.due && j.due <= today;
    return [
      { label: 'Applied', count: jobs.filter(j => SUBMITTED.has(j.stage) || j.applied).length, sub: 'Submitted to date', Icon: Send, target: 'Submitted' },
      { label: 'In progress', count: jobs.filter(j => j.stage === 'in_progress').length, sub: 'Paused / handoff', Icon: PlayCircle, target: 'In progress' },
      { label: 'Saved', count: jobs.filter(j => j.stage === 'saved').length, sub: 'Ready to apply', Icon: Bookmark, target: 'Saved' },
      { label: 'Follow-ups due', count: jobs.filter(isDue).length, sub: 'Today and overdue', Icon: Clock3, target: 'Due' }
    ];
  }, [jobs, today]);

  const weekly = useMemo(() => {
    const monday = new Date();
    monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(d.getDate() + i);
      const iso = d.toLocaleDateString('en-CA');
      return {
        label: d.toLocaleDateString('en', { weekday: 'short' }),
        date: iso,
        count: jobs.filter(j => j.applied === iso).length
      };
    });
    const peak = Math.max(1, ...days.map(d => d.count));
    return {
      days,
      peak,
      total: days.reduce((s, d) => s + d.count, 0),
      todayCount: jobs.filter(j => j.applied === today).length,
      yesterdayCount: jobs.filter(j => j.applied === yesterday).length
    };
  }, [jobs, today, yesterday]);

  const nextUp = useMemo(
    () => jobs.filter(j => j.due).sort((a, b) => a.due.localeCompare(b.due))[0] || null,
    [jobs]
  );

  const sources = useMemo(() => {
    const pool = follow ? jobs.filter(j => j.due) : jobs;
    return [...new Set(pool.map(j => j.source).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  }, [jobs, follow]);

  const effectiveSource = sourceFilter !== 'All' && !sources.includes(sourceFilter) ? 'All' : sourceFilter;

  const filteredRows = useMemo(() => {
    const q = search.toLowerCase().trim();
    const list = jobs.filter(j => {
      if (follow && !j.due) return false;
      if (tab === 'Today' && j.applied !== today) return false;
      if (tab === 'Yesterday' && j.applied !== yesterday) return false;
      if (tab === 'Submitted' && !(SUBMITTED.has(j.stage) || j.applied)) return false;
      if (tab === 'Due' && !(j.due && j.due <= today)) return false;
      if (tab === 'Upcoming' && !(j.due && j.due > today)) return false;
      if (TAB_STAGE[tab] && j.stage !== TAB_STAGE[tab]) return false;
      if (effectiveSource !== 'All' && j.source !== effectiveSource) return false;
      if (follow && stageFilter !== 'All' && j.stage !== stageFilter) return false;
      return [j.company, j.role, j.source, j.via, j.recipient, j.note].some(v => (v || '').toLowerCase().includes(q));
    });
    if (follow) list.sort((a, b) => a.due.localeCompare(b.due));
    return list;
  }, [jobs, follow, tab, today, yesterday, effectiveSource, stageFilter, search]);

  const tabList = follow
    ? ['All', 'Due', 'Upcoming']
    : ['All', 'Today', 'Yesterday', 'Submitted', 'Saved', 'In progress', 'Applied', 'Interview', 'Offer', 'Rejected', 'Withdrawn'];

  const emptyFiltered = Boolean(search.trim() || tab !== 'All' || effectiveSource !== 'All' || (follow && stageFilter !== 'All'));
  const heroSub = {
    Overview: 'Track where you applied today, resume in-progress forms, and clear due follow-ups.',
    Opportunities: 'Every opening across Internshala, Naukri, Unstop, LinkedIn, Twitter, and Instagram.',
    'Follow-ups': 'Filter reminders by source or stage, snooze, or mark outreach sent.'
  }[view];

  return (
    <div className="jobs-page">
      <TopNav
        workspace="jobs"
        activePage={view}
        onSelectPage={next => {
          setView(next);
          setTab('All');
          setSourceFilter('All');
          setStageFilter('All');
          setSearch('');
        }}
      />
      <main>
        <section>
          <div className="heading">
            <div id="light" aria-hidden="true">
              <Spotlight className="hero-spotlight" fill="#d1b2ff" />
            </div>
            <div className="art" aria-hidden="true"><b /><b /><b /><b /></div>
            <div className="hero-copy">
              <div className="eyebrow"><i /> JOBS WORKSPACE</div>
              <h1>{view === 'Overview' ? 'Workspace overview' : view}</h1>
              <p>{heroSub}</p>
              <div className="hero-actions">
                <button type="button" className="primary" onClick={openLogModal}>
                  <CheckCircle2 aria-hidden="true" size={15} strokeWidth={1.8} /> Log application
                </button>
                <button type="button" className="mail-button" onClick={openSaveModal}>
                  <Plus aria-hidden="true" size={15} strokeWidth={1.8} /> Save opening
                </button>
                <button type="button" className="mail-button" onClick={() => setGmailOpen(true)}>
                  <Mail aria-hidden="true" size={15} strokeWidth={1.8} /> Import from Gmail
                </button>
              </div>
            </div>
          </div>

          <div id="metrics" className="metrics-4">
            {metrics.map(({ label, count, sub, Icon, target }) => (
              <button
                key={label}
                type="button"
                className="metric"
                onClick={() => {
                  setView(target === 'Due' ? 'Follow-ups' : 'Opportunities');
                  setTab(target);
                  setSourceFilter('All');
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

          <div className="workspace-grid">
            <div className="panel">
              <div className="panelhead">
                <h2>{follow ? 'Follow-up schedule' : view === 'Overview' ? 'Application activity' : 'All opportunities'}</h2>
                <div className="panel-controls">
                  <div className="queue-filters">
                    <select
                      aria-label="Filter by source"
                      value={effectiveSource}
                      onChange={e => setSourceFilter(e.target.value)}
                    >
                      <option value="All">All sources</option>
                      {sources.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                    {follow && (
                      <select
                        aria-label="Filter by stage"
                        value={stageFilter}
                        onChange={e => setStageFilter(e.target.value)}
                      >
                        <option value="All">All stages</option>
                        {STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                    )}
                  </div>
                  <input
                    id="search"
                    placeholder="Search openings…"
                    aria-label="Search openings"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                  />
                </div>
              </div>

              <div id="tabs">
                {tabList.map(t => (
                  <button
                    key={t}
                    type="button"
                    className={t === tab ? 'active' : ''}
                    onClick={() => setTab(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>

              <div id="rows">
                {follow ? (
                  filteredRows.length > 0 ? (
                    <>
                      <div className="tablehead row-queue">
                        <span>Opportunity</span><span>Stage</span><span>Source</span><span>Follow-up</span><span>Actions</span>
                      </div>
                      {filteredRows.map(j => (
                        <div key={j.id} className="row row-queue">
                          <button type="button" className="agency-lead-btn" onClick={() => openJob(j)}>
                            <strong>{j.role}</strong>
                            <small>{[j.company, j.recipient].filter(Boolean).join(' · ')}</small>
                          </button>
                          <span className={`badge badge-${j.stage}`}>{STAGE_LABEL[j.stage] || j.stage}</span>
                          <span>{j.source || '—'}<small>{j.via}</small></span>
                          <span className={j.due < today ? 'late' : ''}>{j.due}<small>{j.note || 'Follow up'}</small></span>
                          <span className="row-actions">
                            <button type="button" className="secondary" onClick={() => quickFollowup(j, 'snooze')}>Snooze</button>
                            <button type="button" className="secondary" onClick={() => quickFollowup(j, 'sent')}>Mark sent</button>
                          </span>
                        </div>
                      ))}
                    </>
                  ) : (
                    <div className="empty">
                      <i><Inbox aria-hidden="true" size={20} strokeWidth={1.65} /></i>
                      <h3>{emptyFiltered ? 'No matching follow-ups' : 'No follow-ups scheduled'}</h3>
                      <p>{emptyFiltered ? 'Try a different search or filter.' : 'Set a follow-up date when logging an application or editing a record.'}</p>
                    </div>
                  )
                ) : (
                  <>
                    <div className="tablehead">
                      <span>Opportunity</span><span>Source</span><span>Stage</span><span>Applied on</span>
                    </div>
                    {filteredRows.length > 0 ? (
                      filteredRows.map(j => (
                        <button key={j.id} type="button" className="row" onClick={() => openJob(j)}>
                          <span>
                            <strong>{j.role}</strong>
                            <small>{j.company}{j.note ? ' · ' + j.note : ''}</small>
                          </span>
                          <span>{j.source || '—'}<small>{j.via}</small></span>
                          <span className={`badge badge-${j.stage}`}>{STAGE_LABEL[j.stage] || j.stage}</span>
                          <span>
                            {j.applied || '—'}
                            {j.due && <small className={j.due < today ? 'late' : ''}>Due {j.due}</small>}
                          </span>
                        </button>
                      ))
                    ) : (
                      <div className="empty">
                        <i><Inbox aria-hidden="true" size={20} strokeWidth={1.65} /></i>
                        <h3>{emptyFiltered ? 'No matching openings' : 'Log your first application'}</h3>
                        <p>{emptyFiltered ? 'Try another filter or search.' : 'Log an application you submitted or save an opening for later.'}</p>
                        {jobs.length === 0 && (
                          <div className="empty-actions">
                            <button type="button" className="primary" onClick={openLogModal}>Log application</button>
                            <button type="button" className="secondary" onClick={openSaveModal}>Save opening</button>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="rail">
              <div className="panel week">
                <div className="rail-head">
                  <ChartNoAxesColumn aria-hidden="true" size={17} strokeWidth={1.7} />
                  <h2>This week</h2>
                </div>
                <div className="week-total"><b>{weekly.total}</b> applications</div>
                <div className="week-split">
                  <span>Today: <strong>{weekly.todayCount}</strong></span>
                  <span>Yesterday: <strong>{weekly.yesterdayCount}</strong></span>
                </div>
                <div className="bars">
                  {weekly.days.map(d => (
                    <div key={d.date} title={`${d.label}: ${d.count} applications`} className={d.date === today ? 'current' : ''}>
                      <i><b style={{ height: `${(d.count / weekly.peak) * 100}%` }} /></i>
                      <small>{d.label.slice(0, 1)}</small>
                    </div>
                  ))}
                </div>
              </div>

              <div className="panel queue">
                <div className="rail-head">
                  <CalendarDays aria-hidden="true" size={17} strokeWidth={1.7} />
                  <h2>Next follow-up</h2>
                </div>
                {nextUp ? (
                  <button type="button" className="next-job" onClick={() => openJob(nextUp)}>
                    <strong>{nextUp.company}</strong>
                    <small>{nextUp.note || nextUp.role} · {nextUp.due}</small>
                  </button>
                ) : (
                  <p>No follow-ups scheduled</p>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      <dialog
        ref={dialogRef}
        className="lead-panel job-panel"
        aria-labelledby="ftitle"
        onCancel={e => { e.preventDefault(); closeModal(); }}
      >
        <div className="dialoghead">
          <h2 id="ftitle">
            {modalMode === 'save' ? 'Save opening' : modalMode === 'log' ? 'Log application' : activeJob?.role || 'Opportunity'}
          </h2>
          <button type="button" id="close" aria-label="Close" onClick={closeModal}>×</button>
        </div>

        {modalMode === 'edit' && activeJob && (
          <div className="job-meta-bar">
            <span className={`badge badge-${activeJob.stage}`}>{STAGE_LABEL[activeJob.stage] || activeJob.stage}</span>
            {activeJob.url && (
              <a className="job-top-link" href={activeJob.url} target="_blank" rel="noopener noreferrer">
                Open listing ↗
              </a>
            )}
          </div>
        )}

        <form id="form" onSubmit={handleSubmit}>
          <div id="fields">
            {modalMode === 'save' && (
              <>
                <label>Listing link<input type="url" maxLength={3000} value={form.url || ''} onChange={e => setForm(f => ({ ...f, url: e.target.value }))} /></label>
                <label>Company<input type="text" required maxLength={3000} value={form.company || ''} onChange={e => setForm(f => ({ ...f, company: e.target.value }))} /></label>
                <label>Role<input type="text" required maxLength={3000} value={form.role || ''} onChange={e => setForm(f => ({ ...f, role: e.target.value }))} /></label>
                <label>Found on<input type="text" list="job-sources" placeholder="Internshala, LinkedIn, Instagram…" maxLength={3000} value={form.source || ''} onChange={e => setForm(f => ({ ...f, source: e.target.value }))} /></label>
                <label>Reminder date (optional)<input type="date" value={form.follow_up_on || ''} onChange={e => setForm(f => ({ ...f, follow_up_on: e.target.value }))} /></label>
                <label>Next action (optional)<input type="text" maxLength={3000} value={form.next_action || ''} onChange={e => setForm(f => ({ ...f, next_action: e.target.value }))} /></label>
              </>
            )}

            {modalMode === 'log' && (
              <>
                <label>Company<input type="text" required maxLength={3000} value={form.company || ''} onChange={e => setForm(f => ({ ...f, company: e.target.value }))} /></label>
                <label>Role<input type="text" required maxLength={3000} value={form.role || ''} onChange={e => setForm(f => ({ ...f, role: e.target.value }))} /></label>
                <label>Listing link<input type="url" maxLength={3000} value={form.url || ''} onChange={e => setForm(f => ({ ...f, url: e.target.value }))} /></label>
                <div className="lead-pair">
                  <label>Found on<input type="text" list="job-sources" placeholder="Internshala, Naukri…" maxLength={3000} value={form.source || ''} onChange={e => setForm(f => ({ ...f, source: e.target.value }))} /></label>
                  <label>Stage
                    <select value={form.stage || 'applied'} onChange={e => setForm(f => ({ ...f, stage: e.target.value }))}>
                      <option value="applied">Applied</option>
                      <option value="in_progress">In progress</option>
                      <option value="interview">Interview</option>
                      <option value="saved">Saved</option>
                    </select>
                  </label>
                </div>
                <div className="lead-pair">
                  <label>Applied on<input type="date" value={form.applied_on || ''} onChange={e => setForm(f => ({ ...f, applied_on: e.target.value }))} /></label>
                  <label>Applied via<input type="text" list="job-via" placeholder="Portal form, Email…" maxLength={3000} value={form.via || ''} onChange={e => setForm(f => ({ ...f, via: e.target.value }))} /></label>
                </div>
                <label>Recipient / recruiter<input type="text" maxLength={3000} value={form.to || ''} onChange={e => setForm(f => ({ ...f, to: e.target.value }))} /></label>
                <div className="lead-pair">
                  <label>Follow-up date<input type="date" value={form.follow_up_on || ''} onChange={e => setForm(f => ({ ...f, follow_up_on: e.target.value }))} /></label>
                  <label>Next action<input type="text" placeholder="Email recruiter" maxLength={3000} value={form.next_action || ''} onChange={e => setForm(f => ({ ...f, next_action: e.target.value }))} /></label>
                </div>
                <label>Note / blocker<textarea rows={2} maxLength={3000} placeholder="Optional note or where you paused…" value={form.note || ''} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} /></label>
              </>
            )}

            {modalMode === 'edit' && activeJob && (
              <>
                <label>Role<input type="text" required maxLength={3000} value={form.role || ''} onChange={e => setForm(f => ({ ...f, role: e.target.value }))} /></label>
                <label>Company<input type="text" required maxLength={3000} value={form.company || ''} onChange={e => setForm(f => ({ ...f, company: e.target.value }))} /></label>
                <label>Listing link<input type="url" maxLength={3000} value={form.url || ''} onChange={e => setForm(f => ({ ...f, url: e.target.value }))} /></label>
                <div className="lead-pair">
                  <label>Source<input type="text" list="job-sources" maxLength={3000} value={form.source || ''} onChange={e => setForm(f => ({ ...f, source: e.target.value }))} /></label>
                  <label>Stage
                    <select value={form.stage || 'saved'} onChange={e => setForm(f => ({ ...f, stage: e.target.value }))}>
                      {STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </label>
                </div>
                <div className="lead-pair">
                  <label>Applied on<input type="date" value={form.applied_on || ''} onChange={e => setForm(f => ({ ...f, applied_on: e.target.value }))} /></label>
                  <label>Applied via<input type="text" list="job-via" maxLength={3000} value={form.via || ''} onChange={e => setForm(f => ({ ...f, via: e.target.value }))} /></label>
                </div>
                <label>Recipient / recruiter<input type="text" maxLength={3000} value={form.recipient || ''} onChange={e => setForm(f => ({ ...f, recipient: e.target.value }))} /></label>
                <div className="lead-pair">
                  <label>Follow-up date<input type="date" value={form.follow_up_on || ''} onChange={e => setForm(f => ({ ...f, follow_up_on: e.target.value }))} /></label>
                  <label>Next action<input type="text" maxLength={3000} value={form.next_action || ''} onChange={e => setForm(f => ({ ...f, next_action: e.target.value }))} /></label>
                </div>
                {activeJob.due && (
                  <div className="queue-actions">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setForm(f => ({ ...f, follow_up_on: nextDay(f.follow_up_on) }))}
                    >
                      Snooze 1 day
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        setForm(f => ({
                          ...f,
                          follow_up_on: '',
                          next_action: '',
                          note: f.note?.includes('Follow-up sent')
                            ? f.note
                            : ['Follow-up sent', f.note].filter(Boolean).join(' · ')
                        }))
                      }
                    >
                      Mark sent
                    </button>
                  </div>
                )}
                <label>Add timeline note<textarea rows={2} maxLength={3000} placeholder="Interview update, reply summary, or blocker…" value={form.note || ''} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} /></label>
              </>
            )}
          </div>
          <p id="error" role="alert">{formError}</p>
          <button id="submit" className="primary" disabled={saving}>
            {modalMode === 'save' ? 'Save opening' : modalMode === 'log' ? 'Save application' : 'Save changes'}
          </button>
        </form>

        {modalMode === 'edit' && activeJob && (
          <div id="job-delete-area">
            {confirmDelete ? (
              <div className="confirm-delete">
                <span>Delete <strong>{activeJob.company} · {activeJob.role}</strong>?</span>
                <div>
                  <button type="button" className="secondary" onClick={() => setConfirmDelete(false)}>Cancel</button>
                  <button type="button" className="danger-solid" disabled={saving} onClick={handleDelete}>Confirm delete</button>
                </div>
              </div>
            ) : (
              <div className="panel-actions">
                <button type="button" className="danger" onClick={() => setConfirmDelete(true)}>Delete opportunity</button>
              </div>
            )}
          </div>
        )}

        {modalMode === 'edit' && activeJob && (
          <div id="job-history">
            <h3>Timeline</h3>
            {events.length > 0 ? events.map((ev, i) => (
              <div key={i} className="lead-event">
                <small>{ev.day}</small>
                <p>{ev.detail}</p>
              </div>
            )) : <p className="muted">No events recorded yet.</p>}
          </div>
        )}
      </dialog>

      <GmailImportModal
        open={gmailOpen}
        onClose={() => setGmailOpen(false)}
        jobs={jobs}
        onImported={refresh}
      />

      <datalist id="job-sources">
        <option value="Internshala" /><option value="Naukri" /><option value="LinkedIn" />
        <option value="Unstop" /><option value="Twitter" /><option value="Instagram" />
        <option value="Wellfound" /><option value="Email" /><option value="Company site" />
      </datalist>
      <datalist id="job-via">
        <option value="Portal form" /><option value="Email" /><option value="DM" />
        <option value="Easy Apply" /><option value="Referral" />
      </datalist>

      <div id="toast" role="status">{toastMsg}</div>
    </div>
  );
}
