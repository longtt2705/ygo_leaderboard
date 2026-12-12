import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { getRankedTier, getSeasonFrameTier } from '@/lib/utils';
import type { Player } from '@/types';
import { Flame, TrendingDown } from 'lucide-react';
import Image from 'next/image';

export function DuelistAvatar({ player, className = '' }: { player: Player; className?: string }) {
  const seasonTier = getSeasonFrameTier(player);
  return (
    <span className={`duel-avatar ${className}`} data-frame={seasonTier}
      title={seasonTier ? `Last season · ${seasonTier}` : undefined}>
      <span className="duel-avatar-canvas">
        <Avatar className="duel-avatar-face">
          <AvatarImage src={player.avatar || undefined} alt="" className="object-cover" />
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

export function TierMark({ player }: { player: Player }) {
  const label = getRankedTier(player) ?? 'Unranked';
  return (
    <span className="duel-tier" data-tier={label}>
      <span className="duel-tier-crest" aria-hidden="true" />
      {label}
    </span>
  );
}

export function getStreakFire(streak: number) {
  if (streak >= 10) return 'purple';
  if (streak >= 5) return 'blue';
  if (streak >= 3) return 'red';
  if (streak > 0) return 'orange';
}

export function Streak({ player, compact = false }: { player: Player; compact?: boolean }) {
  if (!player.streak) {
    return <span className="duel-streak" role="img" aria-label="No current streak" title="No current streak">–</span>;
  }

  const fire = getStreakFire(player.streak);
  const count = Math.abs(player.streak);
  const result = fire ? (count === 1 ? 'win' : 'wins') : (count === 1 ? 'loss' : 'losses');
  const label = `${count}-${fire ? 'win' : 'loss'} streak`;
  return (
    <span className={`duel-streak${fire ? '' : ' duel-loss'}`} data-streak-fire={fire} role="img" aria-label={label} title={label}>
      {fire ? (
        <Flame size={18} className="duel-streak-flame" strokeWidth={1.4} aria-hidden>
          <path d="M12 19.5a3 3 0 0 1-2.3-4.9c.4.8 1 1.1 1.7 1.1 1.4 0 2.1-1.7 1.8-3.4 1.4 1.2 2 2.8 2 4a3.1 3.1 0 0 1-3.2 3.2Z" fill="currentColor" stroke="none" />
        </Flame>
      ) : compact && <TrendingDown size={16} aria-hidden />}
      {compact ? `${count}${fire ? 'W' : 'L'}` : <span>{count} <span className="duel-streak-unit">{result}</span></span>}
    </span>
  );
}

export function MatchRecord({ player }: { player: Player }) {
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
