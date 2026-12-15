import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { addResult, seasonFinish, summarizeCareer, summarizeSeason } from '../src/lib/playerPerformance';
import { MatchType, PlayerTier, type OpponentRecord, type Player, type SeasonFinish } from '../src/types';

function dateMillis(value: unknown) {
  if (value instanceof Timestamp) return value.toMillis();
  return typeof value === 'number' || typeof value === 'string' ? new Date(value).getTime() : NaN;
}

type Records = Map<string, OpponentRecord[]>;

// Without a season boundary, match dates cannot reconstruct the live record.
// Only expand an earlier summary if the saved counters reproduce it exactly.
function savedSeasonStats(playerId: string, player: Player, rows: unknown) {
  if (player.seasonStats?.matchups || !Array.isArray(rows) || !rows.length) return;
  const ids = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || !row.id || row.id === playerId || ids.has(row.id) ||
        typeof row.name !== 'string' || ![row.wins, row.losses].every(n => Number.isSafeInteger(n) && n >= 0) ||
        !(row.wins || row.losses)) return;
    ids.add(row.id);
  }
  const summary = summarizeSeason([...rows].sort((a, b) => a.id < b.id ? -1 : 1), player);
  if (summary.partial) return;
  if (!player.seasonStats || isDeepStrictEqual({ ...player.seasonStats, matchups: summary.matchups }, summary)) return summary;
}

// A snapshot can also be a mid-season backup. Only import explicit season finishes.
async function selectedSeasons(db: Firestore, ids: string[]) {
  const archives = [];
  let previousEnd = -Infinity;
  let previousNumber = 0;
  for (const id of ids) {
    const snapshot = await db.collection('snapshots').doc(id).get();
    const data = snapshot.data();
    if (data?.ladderVersion !== 1 || !Array.isArray(data.players) || typeof data.name !== 'string') {
      throw new Error('Missing or unpublished season snapshot: ' + id);
    }
    const start = dateMillis(data.startDate);
    const end = dateMillis(data.endDate);
    if (end < previousEnd) throw new Error('List completed seasons oldest first.');
    if (Number.isFinite(end)) previousEnd = end;
    const parsed = Number(/^Season (\d+)$/i.exec(data.name.trim())?.[1]);
    const number = [data.number, parsed].find(n => Number.isSafeInteger(n) && n > previousNumber) ?? previousNumber + 1;
    previousNumber = number;
    const finishes = new Map<string, SeasonFinish>();
    for (const player of data.players as Player[]) {
      if (!player.id || (!player.wins && !player.losses)) continue;
      if (![player.rank, player.lp, player.wins, player.losses].every(n => Number.isSafeInteger(n) && n >= 0) ||
          !Object.values(PlayerTier).includes(player.tier)) {
        throw new Error('Invalid standing for ' + player.id + ' in snapshot ' + id);
      }
      finishes.set(player.id, { ...seasonFinish(player, 'Season ' + number, id), number });
    }
    archives.push({ start, end, finishes, records: new Map<string, OpponentRecord[]>(), ambiguous: new Set<string>() });
  }
  return archives;
}

export async function backfillPlayerPerformance(db: Firestore, apply = false, seasonIds: string[] = []) {
  if (new Set(seasonIds).size !== seasonIds.length || seasonIds.some(id => !id || id.includes('/'))) {
    throw new Error('List each season snapshot ID once, oldest first.');
  }
  const counts = { matches: 0, players: 0, ratings: 0, finishes: 0, missingRatings: 0 };
  // Capture destination versions before reading history. A concurrent match or
  // rollover will fail the write precondition instead of losing a new result.
  const roster = await db.collection('players').where('ladderVersion', '==', 1)
    .select('name', 'wins', 'losses', 'lastSeasonRank', 'lastSeasonTier', 'career', 'seasonStats', 'seasonHistory').get();
  const ratings = await db.collection('playerRatings').select('opponents', 'seasonOpponents').get();
  const ratingById = new Map(ratings.docs.map(doc => [doc.id, doc]));
  const names = new Map(roster.docs.map(doc => [doc.id, doc.get('name')]));
  const archives = await selectedSeasons(db, seasonIds);
  const settings = (await db.doc('settings/currentSeason').get()).data();
  const start = dateMillis(settings?.startedAt);
  // Only a new league can safely use all games as its current season.
  const firstSeason = settings?.startedAt == null && (settings?.number ?? 1) === 1 && !archives.length &&
    !roster.docs.some(row => row.get('lastSeasonRank') != null || row.get('lastSeasonTier') || row.get('seasonHistory')?.length);
  const current: Records | undefined = firstSeason || Number.isFinite(start) ? new Map() : undefined;
  const matches = await db.collection('matches').where('ladderVersion', '==', 1)
    .select('matchType', 'player1Id', 'player2Id', 'player1Name', 'player2Name', 'winnerId',
      'winnerScore', 'loserScore', 'date', 'createdAt').get();
  const records: Records = new Map();
  // For retired opponents, keep their most recently recorded name.
  const rows = matches.docs.map(doc => {
    const match = doc.data();
    return { match, time: dateMillis(match.date ?? match.createdAt) };
  });
  for (const { match, time } of rows.sort((a, b) => (a.time || 0) - (b.time || 0))) {
    const { player1Id, player2Id, winnerId, matchType } = match;
    if ((matchType && matchType !== MatchType.RANKED) || typeof player1Id !== 'string' || typeof player2Id !== 'string' ||
        !player1Id || !player2Id || player1Id === player2Id || ![player1Id, player2Id].includes(winnerId)) continue;
    counts.matches++;
    // A shared end/start instant belongs to the newer season. Genuine overlaps
    // count only towards the career, never twice across two archived seasons.
    const windows = archives.filter((archive, i) => time >= archive.start && time <= archive.end &&
      !(time === archive.end && (time === archives[i + 1]?.start || time === start)));
    const live = firstSeason || time >= start;
    const season = live ? current : windows.length === 1 ? windows[0].records : undefined;
    if (live || windows.length > 1) {
      for (const window of windows) window.ambiguous.add(player1Id).add(player2Id);
    }
    for (const [id, opponent, fallback] of [[player1Id, player2Id, match.player2Name], [player2Id, player1Id, match.player1Name]]) {
      if (!names.has(id)) continue;
      const name = names.get(opponent) || fallback;
      for (const bucket of [records, season]) {
        if (bucket) bucket.set(id, addResult(bucket.get(id) ?? [], opponent,
          typeof name === 'string' && name ? name : 'Unknown duelist', winnerId === id,
          { winnerScore: match.winnerScore, loserScore: match.loserScore }));
      }
    }
  }

  for (const doc of roster.docs) {
    const rating = ratingById.get(doc.id);
    const opponents = records.get(doc.id) ?? [];
    const player = doc.data() as Player;
    const updates: Partial<Player> = {};
    // Previously imported IDs anchor later additions without moving newer finishes.
    const previous = player.seasonHistory ?? [];
    const merged = [...previous];
    let insertAt = 0;
    for (const archive of archives) {
      const finish = archive.finishes.get(doc.id);
      if (!finish) continue;
      finish.headToHead = summarizeSeason(archive.records.get(doc.id) ?? [], finish, archive.ambiguous.has(doc.id));
      const index = merged.findIndex(saved => saved.id === finish.id);
      if (index >= 0) {
        // A rollover can have complete counters even when legacy dates are missing.
        const saved = merged[index].headToHead;
        if (finish.headToHead.partial && saved && !saved.partial &&
            saved.wins === finish.wins && saved.losses === finish.losses) finish.headToHead = saved;
        merged[index] = finish;
        insertAt = index + 1;
      } else merged.splice(insertAt++, 0, finish);
    }
    const added = merged.length - previous.length;
    // Replace the rank-only fallback when the matching archive is supplied
    // after the league's first rollover with performance tracking.
    const fallback = merged[insertAt];
    const last = merged[insertAt - 1];
    if (last && fallback?.wins == null && fallback?.rank === last.rank &&
        (!fallback.tier || fallback.tier === last.tier)) merged.splice(insertAt, 1);
    if (!isDeepStrictEqual(merged, previous)) {
      updates.seasonHistory = merged;
      counts.finishes += added;
    }
    const career = summarizeCareer(opponents);
    // Missing archives can make the known total smaller, but never larger
    // than a complete set of recorded games.
    career.partial = career.wins < merged.reduce((sum, row) => sum + (row.wins ?? 0), player.wins ?? 0) ||
      career.losses < merged.reduce((sum, row) => sum + (row.losses ?? 0), player.losses ?? 0);
    const seasonOpponents = current?.get(doc.id) ?? [];
    const ratingUpdates: { opponents?: OpponentRecord[]; seasonOpponents?: OpponentRecord[] } = {};
    if (opponents.length && !rating) counts.missingRatings++;
    else {
      if ((opponents.length || player.career) && !isDeepStrictEqual(player.career, career)) updates.career = career;
      if (!isDeepStrictEqual(rating?.get('opponents') ?? [], opponents)) ratingUpdates.opponents = opponents;
      if (current) {
        const summary = summarizeSeason(seasonOpponents, player);
        if ((seasonOpponents.length || player.seasonStats || player.wins || player.losses) &&
            !isDeepStrictEqual(player.seasonStats, summary)) updates.seasonStats = summary;
        if (!isDeepStrictEqual(rating?.get('seasonOpponents') ?? [], seasonOpponents)) {
          ratingUpdates.seasonOpponents = seasonOpponents;
        }
      } else {
        const saved = savedSeasonStats(doc.id, player, rating?.get('seasonOpponents'));
        if (saved) updates.seasonStats = saved;
      }
    }
    const updatePlayer = Object.keys(updates).length > 0;
    const updateRating = rating && Object.keys(ratingUpdates).length > 0;
    if (!updatePlayer && !updateRating) continue;
    const batch = db.batch();
    if (updatePlayer) {
      counts.players++;
      batch.update(doc.ref, updates, { lastUpdateTime: doc.updateTime });
    }
    if (updateRating) {
      counts.ratings++;
      batch.update(rating.ref, ratingUpdates, { lastUpdateTime: rating.updateTime });
    }
    if (apply) await batch.commit();
  }
  return { ...counts, unknownSeasonStart: !current };
}

async function main() {
  const [flag, projectId, ...args] = process.argv.slice(2);
  const apply = args.at(-1) === '--apply';
  if (apply) args.pop();
  if (flag !== '--project' || !/^[a-z][a-z0-9-]+$/.test(projectId ?? '') ||
      (args.length && (args.length !== 2 || args[0] !== '--seasons'))) {
    throw new Error('Usage: npx tsx scripts/backfill-player-performance.ts --project PROJECT_ID [--seasons ID1,ID2] [--apply]');
  }
  const app = initializeApp({ projectId });
  try {
    const db = getFirestore(app);
    console.log(apply ? 'Applying player performance to' : 'Previewing player performance for', projectId);
    if (!apply) {
      const snapshots = await db.collection('snapshots').where('ladderVersion', '==', 1)
        .select('name', 'startDate', 'endDate').get();
      console.log('Choose completed seasons only with --seasons ID1,ID2, oldest first.');
      console.table(snapshots.docs.map(doc => ({
        id: doc.id, name: doc.get('name'),
        start: new Date(dateMillis(doc.get('startDate'))), end: new Date(dateMillis(doc.get('endDate'))),
      })).sort((a, b) => a.end.getTime() - b.end.getTime()));
    }
    console.log(await backfillPlayerPerformance(db, apply, args[1]?.split(',')));
  } finally {
    await deleteApp(app);
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}
