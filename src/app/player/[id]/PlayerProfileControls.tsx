'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { getPlayerRating, subscribeToPlayers } from '@/lib/firebaseService';
import type { Player, PlayerRating } from '@/types';

type Standing = Pick<Player, 'rank' | 'tier' | 'lp' | 'wins' | 'losses' | 'streak'>;

export function PlayerProfileControls({ playerId, rank, tier, lp, wins, losses, streak }: Standing & { playerId: string }) {
  const router = useRouter();
  const { currentUser, isAdmin } = useAuth();

  useEffect(() => {
    let requested = '';
    return subscribeToPlayers(players => {
      const current = players.find(player => player.id === playerId);
      if (current && current.rank === rank && current.tier === tier && current.lp === lp &&
          current.wins === wins && current.losses === losses && current.streak === streak) {
        requested = '';
        return;
      }
      const key = current ? [current.rank, current.tier, current.lp, current.wins, current.losses, current.streak].join('/') : 'deleted';
      if (key !== requested) {
        requested = key;
        router.refresh();
      }
    });
  }, [playerId, rank, tier, lp, wins, losses, streak, router]);

  return isAdmin && currentUser ? <RatingDetails key={currentUser.uid} playerId={playerId} /> : null;
}

function RatingDetails({ playerId }: { playerId: string }) {
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState<PlayerRating | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    getPlayerRating(playerId).then(result => {
      if (active) { setRating(result); setFailed(!result); }
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [open, playerId]);

  return <div className="mt-3 text-sm">
    <button type="button" className="duel-state-button" aria-expanded={open} onClick={() => {
      setRating(null); setFailed(false); setOpen(value => !value);
    }}>{open ? 'Hide Elo details' : 'View Elo details'}</button>
    {open && <p className="mt-2" role="status">{failed ? 'Elo details are unavailable.' :
      rating ? `Elo ${rating.elo} · Peak Elo ${rating.peakElo}` : 'Loading Elo details…'}</p>}
  </div>;
}
