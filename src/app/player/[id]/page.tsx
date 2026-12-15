import Link from 'next/link';
import { unstable_cache } from 'next/cache';
import { notFound } from 'next/navigation';
import { ArrowLeft, Layers3, Swords } from 'lucide-react';
import { StandingsNotice } from '@/components/StandingsNotice';
import { getStandingsPreview } from '@/lib/standingsPreview';
import { PlayerProfileControls } from './PlayerProfileControls';
import { ProfileTabs } from './ProfileTabs';
import { performanceView } from '@/lib/playerPerformance';
import { PlayerArtwork } from '@/components/PlayerArtwork';
import { DuelistAvatar, getStreakEffect, MatchRecord, PlayerLocals, Streak, TierMark } from '@/components/DuelistIdentity';
import { StreakBorder } from '@/components/StreakBorder';
import { getPlayerDecks, recordedDeckName } from '@/lib/decks';
import { getSharedArtwork } from '@/lib/deckArtwork';
import { getAllPlayers, getPlayerMatches, getAllLocals, getAllDeckArchetypes, getPlayerDeckPerformance } from '@/lib/firebaseService';
import { getRankedTier } from '@/lib/utils';
import { matchHistoryPoints } from '@/lib/matchHistoryPoints';
import type { Match } from '@/types';
import styles from './profile.module.css';

export const dynamic = 'force-dynamic';

const matchDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });

function deckLabel(name?: string) {
  return recordedDeckName(name) ?? 'Deck not recorded';
}

function DuelRow({ match, playerId }: { match: Match; playerId: string }) {
  const points = matchHistoryPoints(match, playerId);
  const first = match.player1Id === playerId;
  const won = match.winnerId === playerId;
  const opponent = first ? match.player2Name : match.player1Name;
  const opponentId = first ? match.player2Id : match.player1Id;
  const myDeck = deckLabel(first ? match.player1Deck : match.player2Deck);
  const opponentDeck = deckLabel(first ? match.player2Deck : match.player1Deck);
  // Older records sometimes stored scores in seat order, even though their fields say winner/loser.
  const high = Math.max(match.winnerScore, match.loserScore);
  const low = Math.min(match.winnerScore, match.loserScore);
  const score = Number.isFinite(high) && high > low && low >= 0
    ? (won ? [high, low] : [low, high]).join('–') : null;
  return (
    <li className={styles.row} data-result={won ? 'win' : 'loss'}>
      <div className={styles.outcome}><strong>{won ? 'Victory' : 'Defeat'}</strong>{score && <span>{score}</span>}</div>
      <div className={styles.matchup}>
        <Link href={`/player/${opponentId}`}><small>vs</small> {opponent}</Link>
        <div className={styles.decksPlayed}>
          <span>{myDeck}</span><Swords size={13} role="img" aria-label="versus" /><span>{opponentDeck}</span>
        </div>
      </div>
      <div className={styles.when}>
        {points && <strong>{points.label}</strong>}
        {points?.transition && <small>{points.transition}</small>}
        {points?.breakdown && (
          <dl className={styles.breakdown} aria-label="LP breakdown">
            {points.breakdown.map(({ label, amount }) => (
              <div key={label}><dt>{label}</dt><dd>{amount}</dd></div>
            ))}
          </dl>
        )}
        {Number.isFinite(match.date.getTime()) && <time dateTime={match.date.toISOString()}>{matchDate.format(match.date)}</time>}
      </div>
    </li>
  );
}

export default async function PlayerProfile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const preview = await getStandingsPreview();
  const [players, history, locals, archetypes] = preview ? [
    preview.players,
    preview.history[id] ?? [], preview.locals, preview.archetypes,
  ] as const : await Promise.all([
    getAllPlayers(), getPlayerMatches(id, 10).catch(() => null),
    getAllLocals().catch(() => []), getAllDeckArchetypes().catch(() => []),
  ]);
  const player = players.find(player => player.id === id) ??
    preview?.snapshots.flatMap(season => season.players).find(player => player.id === id);
  if (!player) notFound();
  const effect = getStreakEffect(player.streak);
  const matches = history ?? [];
  const decks = getPlayerDecks(player).sort((a, b) => Number(b.isMain) - Number(a.isMain));
  const deckArtwork = Object.fromEntries(archetypes.flatMap(deck => {
    const url = getSharedArtwork(deck.imageUrl) ?? getSharedArtwork(deck.bossMonsterImageUrl);
    return url ? [[deck.name.trim().toLowerCase(), url]] : [];
  }));
  // Keep profile loads bounded. Open the full player history only on demand,
  // and bypass the cached summary when a match or season reset changes the record.
  const deckRevision = [matches[0]?.id, player.wins, player.losses, player.seasonHistory?.length].join('/');
  async function loadDecks() {
    'use server';
    return unstable_cache(() => getPlayerDeckPerformance(id),
      ['player-decks-v1', id, deckRevision], { revalidate: 300 })();
  }
  const localMap = Object.fromEntries(locals.map(local => [local.id, local.name]));
  const stats = [
    ['Streak', <Streak key="streak" player={player} />],
    ['Win rate', `${player.winRate}%`],
    ['Match record', <MatchRecord key="record" player={player} />], ['Matches played', player.totalMatches],
  ] as const;

  return (
    <main className={`duel-page ${styles.page}`}>
      <div className="duel-shell">
        <Link href="/" className={styles.back}><ArrowLeft size={16} /> Leaderboard</Link>
        {preview && <StandingsNotice expiresAt={preview.expiresAt} />}
        <section className={styles.identity} data-frame-tier={getRankedTier(player)}
          data-streak-effect={effect} aria-labelledby="player-name">
          <StreakBorder effect={effect} />
          <div className={`ranked-frame-face ${styles.identityFace}`}>
            <div className={styles.art}><PlayerArtwork player={player} archetypes={archetypes} variant="detail" priority /></div>
            <div className={styles.identityBody}>
              <DuelistAvatar player={player} className={styles.avatar} />
              <div className={styles.nameplate}>
                <div className={styles.tier}><TierMark player={player} />{player.rank > 0 && <span>Rank #{player.rank}</span>}</div>
                <h1 id="player-name">{player.name}</h1>
                <PlayerLocals player={player} localMap={localMap} />
              </div>
            </div>
            <dl className={styles.stats}>{stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </div>
        </section>
        {!preview && <PlayerProfileControls key={id} playerId={id} rank={player.rank} tier={player.tier} lp={player.lp}
          wins={player.wins} losses={player.losses} streak={player.streak} />}
        <div className={styles.columns}>
          <section className={styles.roster} aria-labelledby="deck-roster">
            <h2 id="deck-roster"><Layers3 size={20} /> Deck roster</h2>
            {decks.length ? <ul>{decks.map(deck => (
              <li key={deck.archetypeName}><span className={styles.deckIcon} aria-hidden="true"><Layers3 size={18} /></span>
                <span className={styles.deckName}>{deck.archetypeName}{deck.isMain && <small>Primary</small>}</span>
              </li>
            ))}</ul> : <p className={styles.empty}>No decks saved yet.</p>}
          </section>
          <ProfileTabs key={id}
            form={matches.length > 0 && <div className={styles.form} aria-label="Recent form, oldest to newest">
              <span>Recent form</span><div>{matches.slice().reverse().map(match =>
                <abbr key={match.id} title={match.winnerId === id ? 'Victory' : 'Defeat'} data-win={match.winnerId === id}>{match.winnerId === id ? 'W' : 'L'}</abbr>)}</div>
            </div>}
            history={matches.length ? <ol className={styles.log}>{matches.map(match =>
              <DuelRow key={match.id} match={match} playerId={id} />)}</ol>
              : <p className={styles.empty}>{history ? 'No matches recorded yet.' : 'Match history is temporarily unavailable. Reload to try again.'}</p>}
            performance={performanceView(player, players)}
            deckArtwork={deckArtwork} deckRevision={deckRevision} loadDecksAction={preview ? undefined : loadDecks}
          />
        </div>
      </div>
    </main>
  );
}
