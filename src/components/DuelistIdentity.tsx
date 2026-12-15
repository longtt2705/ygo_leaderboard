import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { getRankedTier, getSeasonFrameTier, PLACEMENT_MATCHES } from '@/lib/utils';
import type { Player } from '@/types';
import { Flame } from 'lucide-react';
import Image from 'next/image';
import React from 'react';

export function DuelistAvatar({ player, className = '' }: {
  player: Pick<Player, 'name' | 'avatar' | 'lastSeasonTier'>;
  className?: string;
}) {
  const seasonTier = getSeasonFrameTier(player);
  return (
    <span className={`duel-avatar ${className}`} data-frame={seasonTier}
      title={seasonTier ? `Last season · ${seasonTier}` : undefined}>
      <span className="duel-avatar-canvas">
        <Avatar className="duel-avatar-face">
          <AvatarImage src={player.avatar || undefined} alt="" className="absolute inset-0 object-cover" />
          <AvatarFallback>{player.name.trim().charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        {seasonTier && <Image src={`/${seasonTier}.webp`} alt={`Last season ${seasonTier} frame`} width={200} height={259} className="duel-avatar-frame" />}
      </span>
    </span>
  );
}

export function DogBadge() {
  return (
    <Image className="duel-dog-badge" src="/dog-tier.webp" width={32} height={32}
      alt="Bottom two" title="Bottom two" unoptimized />
  );
}

export function TierMark({ player }: { player: Pick<Player, 'rank' | 'tier' | 'lp' | 'totalMatches'> }) {
  const label = getRankedTier(player) ?? 'Unranked';
  const ranked = player.rank > 0;
  return (
    <span className="duel-tier" data-tier={label}>
      <span className="duel-tier-name"><span className="duel-tier-crest" aria-hidden />{label}</span>
      <span className="duel-tier-points" title={ranked ? 'League points' : 'Placement matches'}>
        <span aria-hidden>·</span>{' '}
        {ranked ? <>{player.lp?.toLocaleString('en-US') ?? '—'} <small>LP</small></> : (
          <><span className="sr-only">Placement matches </span>{player.totalMatches}/{PLACEMENT_MATCHES}</>
        )}
      </span>
    </span>
  );
}

export function getStreakEffect(streak: number) {
  if (streak <= -2) return 'frost';
  if (streak >= 10) return 'purple';
  if (streak >= 5) return 'blue';
  if (streak >= 3) return 'red';
  if (streak >= 2) return 'orange';
}

function IceCrystal() {
  return (
    <svg className="duel-streak-crystal" width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      {[0, 60, 120, 180, 240, 300].map(angle => (
        <g key={angle} transform={`rotate(${angle} 12 12)`}>
          <path d="M12 0l1.6 3.2-.5 2.3L16 4l-.8 2.8-2 1.3v2.4L12 12l-1.2-1.5V8.1l-2-1.3L8 4l2.9 1.5-.5-2.3Z" />
          <path fill="currentColor" d="M12 0v12l-1.2-1.5V8.1l-2-1.3L8 4l2.9 1.5-.5-2.3Z" />
        </g>
      ))}
    </svg>
  );
}

export function Streak({ player, compact = false }: { player: Pick<Player, 'streak'>; compact?: boolean }) {
  if (!player.streak) {
    return <span className="duel-streak" role="img" aria-label="No current streak" title="No current streak">–</span>;
  }

  const won = player.streak > 0;
  const effect = getStreakEffect(player.streak);
  const count = Math.abs(player.streak);
  const outcome = won ? 'win' : 'loss';
  const unit = count === 1 ? outcome : won ? 'wins' : 'losses';
  const label = count === 1 ? `1 ${outcome}` : `${count}-${outcome} streak`;
  return (
    <span className="duel-streak" data-streak-effect={effect} role="img" aria-label={label} title={label}>
      {won ? (
        <Flame size={18} className="duel-streak-flame" strokeWidth={1.4} aria-hidden>
          <path d="M12 19.5a3 3 0 0 1-2.3-4.9c.4.8 1 1.1 1.7 1.1 1.4 0 2.1-1.7 1.8-3.4 1.4 1.2 2 2.8 2 4a3.1 3.1 0 0 1-3.2 3.2Z" fill="currentColor" stroke="none" />
        </Flame>
      ) : <IceCrystal />}
      {compact ? `${count}${won ? 'W' : 'L'}` : <span>{count} <span className="duel-streak-unit">{unit}</span></span>}
    </span>
  );
}

export function MatchRecord({ player }: { player: Pick<Player, 'wins' | 'losses'> }) {
  return (
    <span className="duel-record">
      <span className="sr-only">{player.wins} {player.wins === 1 ? 'win' : 'wins'}, {player.losses} {player.losses === 1 ? 'loss' : 'losses'}</span>
      <span className="duel-win" aria-hidden>{player.wins}W</span>{' '}
      <span className="duel-loss" aria-hidden>{player.losses}L</span>
    </span>
  );
}

export function PlayerLocals({ player, localMap }: { player: Player; localMap: Record<string, string> }) {
  const names = (player.locals ?? []).map(id => localMap[id] || id);
  return names.length ? <span className="duel-locals">{names.join(' · ')}</span> : null;
}
