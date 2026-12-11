'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, LogIn, LogOut, Timer, Trophy, UserRound } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import styles from './public-header.module.css';

const adminLinks = [
  { href: '/admin', label: 'Admin dashboard' },
  { href: '/admin/players', label: 'Manage players' },
  { href: '/admin/add-match', label: 'Record match' },
  { href: '/admin/add-local', label: 'Add local' },
  { href: '/admin/add-archetype', label: 'Manage archetypes' }
];

export function PublicHeader() {
  const { currentUser, isAdmin, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent | FocusEvent) {
      if (!nav.current?.contains(event.target as Node)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return (
    <header className="duel-nav">
      <div className={`duel-shell ${styles.navInner}`}>
        <Link href="/" className="duel-brand" aria-label="Yu-Gi-Oh! local leaderboard">
          <span className="duel-brand-glyph" aria-hidden><i /><i /><i /></span>
          <span>Yu-Gi-Oh!</span>
        </Link>
        <Link href="/" className="duel-rankings-link"><Trophy size={15} aria-hidden />Leaderboard</Link>
        <Link href="/master-duel-counter" className={styles.counter} aria-label="Master Duel Counter" title="Master Duel Counter">
          <Timer size={17} strokeWidth={2} aria-hidden />
          <span><span className={styles.prefix}>Master Duel </span>Counter</span>
        </Link>
        <nav ref={nav} aria-label="Account" className="duel-account">
          {currentUser ? <>
            <button ref={trigger} className="duel-account-button" type="button" aria-expanded={open} aria-controls="duel-account-menu" onClick={() => setOpen(!open)}>
              <UserRound size={16} aria-hidden /><span>{currentUser.displayName || currentUser.email || 'Account'}</span><ChevronDown size={14} aria-hidden />
            </button>
            {open && <div id="duel-account-menu" className="duel-menu">
              <Link href="/profile" onClick={() => setOpen(false)}>My profile</Link>
              {isAdmin && adminLinks.map(({ href, label }) => <Link key={href} href={href} onClick={() => setOpen(false)}>{label}</Link>)}
              <button type="button" onClick={async () => {
                try { await logout(); setOpen(false); } catch (error) { console.error('Unable to sign out', error); }
              }}><LogOut size={15} aria-hidden />Sign out</button>
            </div>}
          </> : <Link href="/admin/login" className="duel-account-button"><LogIn size={16} aria-hidden />Sign in</Link>}
        </nav>
      </div>
    </header>
  );
}
