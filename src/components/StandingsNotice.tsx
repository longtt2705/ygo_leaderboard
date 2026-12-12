'use client';

import { useEffect } from 'react';

export function StandingsNotice({ expiresAt }: { expiresAt: number }) {
  useEffect(() => {
    const reload = () => window.location.reload();
    const checkExpiry = () => { if (Date.now() >= expiresAt) reload(); };
    const timer = window.setTimeout(reload, Math.max(1000, expiresAt - Date.now()));
    window.addEventListener('pageshow', checkExpiry);
    document.addEventListener('visibilitychange', checkExpiry);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pageshow', checkExpiry);
      document.removeEventListener('visibilitychange', checkExpiry);
    };
  }, [expiresAt]);

  return (
    <p className="duel-season-status mb-4" role="status">
      Read-only snapshot · Dec 12, 10:25 AM Vietnam time · Live refresh at 3 PM
    </p>
  );
}
