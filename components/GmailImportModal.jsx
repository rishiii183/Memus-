'use client';

import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '@/lib/api';

export function GmailImportModal({ open, onClose, jobs, onImported }) {
  const dialogRef = useRef(null);
  const fileRef = useRef(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [configured, setConfigured] = useState(false);
  const [rows, setRows] = useState([]);
  const [nextCursor, setNextCursor] = useState('');
  const [edits, setEdits] = useState({});
  const [selected, setSelected] = useState({});
  const [summary, setSummary] = useState(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      if (!dlg.open) dlg.showModal();
      setSummary(null);
      setRows([]);
      setSelected({});
      setEdits({});
      setNextCursor('');
      loadStatus();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open]);

  async function run(fn) {
    setBusy(true);
    setStatusMsg('Loading…');
    try {
      await fn();
      setStatusMsg('');
    } catch (e) {
      setStatusMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function loadPage(cursor, append = false) {
    const data = await apiRequest('gmail/preview', { page: cursor });
    setNextCursor(data.next || '');
    setRows(prev => {
      const seen = new Set(append ? prev.map(r => r.id) : []);
      const fresh = data.rows.filter(r => !seen.has(r.id));
      const merged = append ? [...prev, ...fresh] : fresh;
      setEdits(old => {
        const copy = { ...old };
        for (const r of fresh) {
          const exact = r.matches?.length === 1 ? r.matches[0] : null;
          copy[r.id] = {
            company: r.company || '',
            role: r.role || '',
            job: exact ? String(exact.id) : ''
          };
        }
        return copy;
      });
      return merged;
    });
  }

  async function loadStatus() {
    await run(async () => {
      const state = await apiRequest('gmail/status');
      setEmail(state.email || '');
      setConfigured(Boolean(state.configured));
      if (state.email) await loadPage('', false);
    });
  }

  async function handleConnect() {
    await run(async () => {
      let credentials;
      if (!configured) {
        const f = fileRef.current?.files?.[0];
        if (!f) throw Error('Choose your OAuth client JSON first.');
        credentials = JSON.parse(await f.text());
      }
      const { url } = await apiRequest('gmail/connect', { credentials });
      window.location.assign(url);
    });
  }

  async function handleDisconnect() {
    await run(async () => {
      await apiRequest('gmail/disconnect', {});
      setEmail('');
      setRows([]);
      setSelected({});
      setEdits({});
      setNextCursor('');
    });
  }

  async function handleImport() {
    const ids = Object.keys(selected).filter(id => selected[id]);
    if (!ids.length) return;
    await run(async () => {
      const items = ids.map(id => ({
        id,
        company: edits[id]?.company || '',
        role: edits[id]?.role || '',
        job: Number(edits[id]?.job) || undefined
      }));
      const res = await apiRequest('gmail/import', { items });
      setSummary(res);
      setRows([]);
      setSelected({});
      await onImported?.();
    });
  }

  const selectedCount = Object.values(selected).filter(Boolean).length;

  return (
    <dialog
      ref={dialogRef}
      className="gmail-dialog"
      aria-labelledby="gmail-title"
      onCancel={e => { e.preventDefault(); onClose(); }}
    >
      <div className="dialoghead">
        <h2 id="gmail-title">Import from Gmail</h2>
        <button type="button" aria-label="Close" className="mail-close" onClick={onClose}>×</button>
      </div>
      <div className="mail-body" style={{ opacity: busy ? 0.65 : 1, pointerEvents: busy ? 'none' : 'auto' }}>
        {summary ? (
          <div>
            <p>Import complete.</p>
            <p>{summary.created} created · {summary.updated} saved openings updated · {summary.skipped} already logged</p>
            <button type="button" className="secondary" onClick={onClose}>Close</button>
          </div>
        ) : !email ? (
          <div>
            <p>Connect a mailbox to review application receipts. You choose which records to add.</p>
            {!configured && (
              <details open>
                <summary>Set up Google access</summary>
                <p>Enable the Gmail API in your Google Cloud project, add your Gmail address as a test user, and download a Desktop app OAuth client JSON.</p>
                <a href="https://console.cloud.google.com/apis/library/gmail.googleapis.com" target="_blank" rel="noopener noreferrer">Open Google Cloud ↗</a>
                <label>
                  OAuth client JSON
                  <input ref={fileRef} type="file" accept=".json,application/json" />
                </label>
              </details>
            )}
            <button type="button" className="secondary" onClick={handleConnect}>Connect Gmail</button>
          </div>
        ) : (
          <div>
            <p className="mail-account">
              <span>{email}</span>
              <button type="button" className="secondary" onClick={handleDisconnect}>Disconnect</button>
            </p>
            <p>Review likely application receipts. Check the sender and date, then select confirmed submissions.</p>
            <div className="receipts">
              {rows.length === 0 && !busy && <p className="muted">No application receipts found.</p>}
              {rows.map(r => {
                const exact = r.matches?.length === 1 ? r.matches[0] : null;
                const locked = r.known || ['applied', 'interview', 'offer', 'rejected', 'withdrawn'].includes(exact?.stage);
                const edit = edits[r.id] || { company: r.company || '', role: r.role || '', job: '' };
                return (
                  <article key={r.id} className="receipt">
                    <label className="mail-check">
                      <input
                        type="checkbox"
                        disabled={locked}
                        checked={Boolean(selected[r.id])}
                        onChange={e => setSelected(prev => ({ ...prev, [r.id]: e.target.checked }))}
                      />
                      <strong>{r.subject || 'Untitled receipt'}</strong>
                    </label>
                    <small>{r.from} · {r.date}</small>
                    <p>{r.snippet}</p>
                    {locked ? (
                      <b className="badge">Already logged</b>
                    ) : (
                      <>
                        <div className="mail-edit">
                          <label>
                            Company
                            <input
                              value={edit.company}
                              onChange={e => setEdits(prev => ({ ...prev, [r.id]: { ...edit, company: e.target.value } }))}
                            />
                          </label>
                          <label>
                            Role
                            <input
                              value={edit.role}
                              onChange={e => setEdits(prev => ({ ...prev, [r.id]: { ...edit, role: e.target.value } }))}
                            />
                          </label>
                        </div>
                        <label>
                          Match an existing opportunity
                          <select
                            value={edit.job}
                            onChange={e => setEdits(prev => ({ ...prev, [r.id]: { ...edit, job: e.target.value } }))}
                          >
                            <option value="">Create or match by company and role</option>
                            {jobs.map(j => (
                              <option key={j.id} value={j.id}>
                                {j.company} · {j.role} ({j.stage})
                              </option>
                            ))}
                          </select>
                        </label>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
            <div className="mail-actions">
              {nextCursor && (
                <button type="button" className="secondary" onClick={() => run(() => loadPage(nextCursor, true))}>
                  Load more
                </button>
              )}
              <button type="button" className="secondary" disabled={!selectedCount} onClick={handleImport}>
                Import selected ({selectedCount})
              </button>
            </div>
          </div>
        )}
      </div>
      <p role="status" className="mail-status">{statusMsg}</p>
    </dialog>
  );
}
