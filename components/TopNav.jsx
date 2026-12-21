'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Layers3,
  BriefcaseBusiness,
  Users,
  ChevronDown,
  Check,
  LayoutDashboard,
  Clock3
} from 'lucide-react';

const NAV_ITEMS = {
  jobs: [
    { key: 'Overview', label: 'Overview', Icon: LayoutDashboard },
    { key: 'Opportunities', label: 'Opportunities', Icon: BriefcaseBusiness },
    { key: 'Follow-ups', label: 'Follow-ups', Icon: Clock3 }
  ],
  agency: [
    { key: 'Pipeline', label: 'Pipeline', Icon: LayoutDashboard },
    { key: 'Clients', label: 'Clients', Icon: BriefcaseBusiness },
    { key: 'Follow-ups', label: 'Follow-ups', Icon: Clock3 }
  ]
};

export function TopNav({ workspace, activePage, onSelectPage }) {
  const [open, setOpen] = useState(false);
  const [dateLabel, setDateLabel] = useState('');
  const menuRef = useRef(null);
  const triggerRef = useRef(null);
  const itemsRef = useRef([]);

  const isAgency = workspace === 'agency';
  const navItems = isAgency ? NAV_ITEMS.agency : NAV_ITEMS.jobs;

  useEffect(() => {
    setDateLabel(
      new Date().toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      })
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    const onClick = e => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = e => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function onMenuKeyDown(e) {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setOpen(true);
      requestAnimationFrame(() => {
        const list = itemsRef.current.filter(Boolean);
        (e.key === 'ArrowDown' ? list[0] : list[list.length - 1])?.focus();
      });
      return;
    }
    if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const list = itemsRef.current.filter(Boolean);
      const idx = list.indexOf(document.activeElement);
      const next = e.key === 'ArrowDown' ? (idx + 1) % list.length : (idx - 1 + list.length) % list.length;
      list[next]?.focus();
    }
  }

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="topbar-left">
          <Link className="brand" href={isAgency ? '/agency' : '/jobs'}>
            <b className={`mark ${isAgency ? 'mark-agency' : ''}`}>
              <Layers3 aria-hidden="true" size={19} strokeWidth={1.75} />
            </b>
            <span>Mamius</span>
          </Link>
          <span className="topbar-sep" aria-hidden="true" />
          <div className={`ws-menu ${open ? 'is-open' : ''}`} ref={menuRef} onKeyDown={onMenuKeyDown}>
            <button
              ref={triggerRef}
              type="button"
              className="ws-trigger"
              aria-haspopup="menu"
              aria-expanded={open}
              aria-label="Switch workspace"
              onClick={e => {
                e.stopPropagation();
                setOpen(v => !v);
              }}
            >
              <span className={`ws-badge ${isAgency ? 'ws-badge-agency' : 'ws-badge-jobs'}`}>
                {isAgency ? (
                  <Users aria-hidden="true" size={14} strokeWidth={1.75} />
                ) : (
                  <BriefcaseBusiness aria-hidden="true" size={14} strokeWidth={1.75} />
                )}
              </span>
              <span className="ws-name">{isAgency ? 'Agency' : 'Jobs'}</span>
              <span className="ws-chev">
                <ChevronDown aria-hidden="true" size={14} strokeWidth={2} />
              </span>
            </button>
            <div className="ws-dropdown" role="menu" hidden={!open}>
              <div className="ws-label">Switch workspace</div>
              <Link
                ref={el => { itemsRef.current[0] = el; }}
                className={`ws-option ${!isAgency ? 'is-active' : ''}`}
                href="/jobs"
                role="menuitem"
                onClick={() => setOpen(false)}
              >
                <span className="ws-badge ws-badge-jobs">
                  <BriefcaseBusiness aria-hidden="true" size={16} strokeWidth={1.7} />
                </span>
                <span className="ws-copy">
                  <strong>Jobs</strong>
                  <small>Applications &amp; follow-ups</small>
                </span>
                {!isAgency && (
                  <span className="ws-check">
                    <Check aria-hidden="true" size={15} strokeWidth={2.2} />
                  </span>
                )}
              </Link>
              <Link
                ref={el => { itemsRef.current[1] = el; }}
                className={`ws-option ${isAgency ? 'is-active' : ''}`}
                href="/agency"
                role="menuitem"
                onClick={() => setOpen(false)}
              >
                <span className="ws-badge ws-badge-agency">
                  <Users aria-hidden="true" size={16} strokeWidth={1.7} />
                </span>
                <span className="ws-copy">
                  <strong>Agency</strong>
                  <small>Prospects &amp; client pipeline</small>
                </span>
                {isAgency && (
                  <span className="ws-check">
                    <Check aria-hidden="true" size={15} strokeWidth={2.2} />
                  </span>
                )}
              </Link>
            </div>
          </div>
        </div>

        <nav className="topnav" aria-label={isAgency ? 'Agency navigation' : 'Jobs navigation'}>
          {navItems.map(({ key, label, Icon }) => {
            const active = activePage === key;
            return (
              <button
                key={key}
                type="button"
                className={active ? 'active' : ''}
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectPage(key)}
              >
                <Icon aria-hidden="true" size={15} strokeWidth={1.7} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="topbar-right">
          {dateLabel && <span className="topbar-date">{dateLabel}</span>}
          <div className={`profile ${isAgency ? 'profile-agency' : ''}`} title={isAgency ? 'Mamius · Agency workspace' : 'Mamius · Personal workspace'}>
            <b>M</b>
          </div>
        </div>
      </div>
    </header>
  );
}
