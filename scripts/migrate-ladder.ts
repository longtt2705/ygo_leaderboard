import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp, type DocumentData, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { fromElo, PLACEMENT_MATCHES, rankPlayers } from '../src/lib/ladder';
import { PlayerTier, type Player } from '../src/types';

const publicMatchKeys = [
  'id', 'player1Id', 'player2Id', 'player1Name', 'player2Name', 'player1Deck', 'player2Deck',
  'winnerId', 'date', 'createdAt', 'duration', 'matchType', 'winnerScore', 'loserScore',
];
const publicPlayerKeys = [
  'id', 'userId', 'name', 'avatar', 'backgroundImageUrl', 'rank', 'wins', 'losses',
  'winRate', 'mainDeck', 'totalMatches', 'streak', 'lastSeasonRank', 'createdAt', 'updatedAt',
];
const publicSnapshotKeys = ['id', 'name', 'startDate', 'endDate', 'createdAt', 'totalPlayers'];

// Old imports may have additional map fields. Rebuild every public map and array so
// nested historical ratings and future unknown columns stay in the private copy.
function scalars(row: DocumentData, keys: string[]) {
  return Object.fromEntries(keys.flatMap(key => {
    const value = row[key];
    return value != null && (['string', 'number', 'boolean'].includes(typeof value) ||
      value instanceof Timestamp || value instanceof Date) ? [[key, value]] : [];
  }));
}

function publicMatch(row: DocumentData): DocumentData {
  return { ...scalars(row, publicMatchKeys), ladderVersion: 1 };
}

function publicPlayer(row: DocumentData) {
  for (const key of ['elo', 'peakElo', 'lastSeasonElo', 'lastSeasonPeakElo']) {
    if ((key === 'elo' || row[key] != null) && !Number.isSafeInteger(row[key])) {
      throw new Error('Invalid legacy rating in ' + key + '. Repair the source record and retry.');
    }
  }
  const tier = Object.values(PlayerTier).includes(row.tier) ? row.tier as PlayerTier : undefined;
  return {
    ...scalars(row, publicPlayerKeys),
    ...fromElo(row.elo, tier),
    ...(Number.isSafeInteger(row.lastSeasonElo) ? { lastSeasonTier: fromElo(row.lastSeasonElo).tier } : {}),
    decks: (row.decks ?? []).map((deck: DocumentData) => scalars(deck, ['archetypeId', 'archetypeName', 'isMain'])),
    locals: (row.locals ?? []).filter((local: unknown) => typeof local === 'string'),
    recentMatches: (row.recentMatches ?? []).map(publicMatch),
    ladderVersion: 1,
  };
}

function publicSnapshot(row: DocumentData) {
  return {
    ...scalars(row, publicSnapshotKeys),
    players: (row.players ?? []).map(publicPlayer),
    metadata: scalars(row.metadata ?? {}, ['totalMatches', 'mostPlayedDeck']),
    ladderVersion: 1,
  };
}

function latestGames(matches: QueryDocumentSnapshot[], cutover: number) {
  const activity = new Map<string, number>();
  for (const doc of matches) {
    const m = doc.data();
    if (m.matchType !== 'ranked' || m.player1Id === m.player2Id ||
      ![m.player1Id, m.player2Id].includes(m.winnerId)) continue;
    const value = m.date ?? m.createdAt;
    const at = value instanceof Timestamp ? value.toMillis() : new Date(value).getTime();
    if (!Number.isFinite(at) || at > cutover) continue;
    for (const id of [m.player1Id, m.player2Id]) {
      if (typeof id === 'string' && at > (activity.get(id) ?? -Infinity)) activity.set(id, at);
    }
  }
  return activity;
}

// Reserve ordinals already committed during an interrupted migration. The remaining
// players keep their relative order under the original Elo leaderboard's tie-break.
function legacyRanks(players: QueryDocumentSnapshot[]) {
  const reserved = new Set<number>();
  const remaining = players.filter(doc => {
    if (doc.get('ladderVersion') === 1) {
      if (doc.get('migrationRank') > 0) reserved.add(doc.get('migrationRank'));
      return false;
    }
    return doc.get('totalMatches') >= PLACEMENT_MATCHES;
  });
  const previousRank = (doc: QueryDocumentSnapshot) => doc.get('lastSeasonRank') > 0 ? doc.get('lastSeasonRank') : Infinity;
  remaining.sort((a, b) => b.get('elo') - a.get('elo') || previousRank(a) - previousRank(b) || a.id.localeCompare(b.id));
  const ranks = new Map<string, number>();
  let rank = 1;
  for (const doc of remaining) {
    while (reserved.has(rank)) rank++;
    ranks.set(doc.id, rank++);
  }
  return ranks;
}

type Pair = { publicData: DocumentData; privateData: DocumentData; collection: string };

async function convert(db: Firestore, row: QueryDocumentSnapshot, pair: Pair) {
  await db.runTransaction(async transaction => {
    const ref = row.ref;
    const fresh = await transaction.get(ref);
    if (fresh.get('ladderVersion') === 1) return;
    if (!fresh.exists || !fresh.updateTime?.isEqual(row.updateTime)) throw new Error(ref.path + ' changed during migration. Retry with other writers stopped.');
    transaction.create(db.collection(pair.collection).doc(row.id), pair.privateData);
    transaction.set(ref, pair.publicData);
  });
}

interface PreviewRow {
  playerId: string;
  player: string;
  legacyRank: number | null;
  legacyTier: PlayerTier;
  baseTier: PlayerTier;
  baseLP: number;
  effectiveRank: number | null;
  effectiveTier: PlayerTier | null;
  effectiveLP: number | null;
}

export async function migrateLadder(
  db: Firestore, apply = false, now = Date.now(), preview?: (rows: PreviewRow[]) => void,
): Promise<{ players: number; matches: number; snapshots: number }> {
  const lock = db.doc('settings/ladderMigration');
  const previous = await lock.get();
  let cutover: number = previous.get('cutoverMs') ?? now;
  if (apply && previous.get('status') === 'complete') {
    // A repeated apply must not close registration and match reporting just to
    // discover that everything is already converted.
    const pending = await migrateLadder(db, false, now);
    if (Object.values(pending).every(count => count === 0)) return pending;
  }
  if (apply) {
    cutover = await db.runTransaction(async transaction => {
      const state = await transaction.get(lock);
      const anchor: number = state.get('cutoverMs') ?? now;
      // Resume with the same cutover after a failure. Versioned rows are skipped.
      transaction.set(lock, { status: 'running', cutoverMs: anchor });
      return anchor;
    });
  }
  const [players, matches, snapshots] = await Promise.all(
    ['players', 'matches', 'snapshots'].map(name => db.collection(name).get())
  );
  const activity = latestGames(matches.docs, cutover);
  const ranks = legacyRanks(players.docs);
  const counts = { players: 0, matches: 0, snapshots: 0 };
  const seeds = new Map<string, Player>();
  for (const group of [players, matches, snapshots]) {
    for (const row of group.docs) {
      const data = row.data();
      if (data.ladderVersion === 1) {
        if (preview && group === players) seeds.set(row.id, { ...data, id: row.id } as Player);
        continue;
      }
      let pair: Pair;
      try {
        if (group === players) {
          const rank = ranks.get(row.id);
          const player = publicPlayer(data);
          // Preserve raw fields and nested historical records in the admin document.
          const privateData = Object.fromEntries(Object.entries(data).filter(([key]) =>
            !publicPlayerKeys.includes(key) && key !== 'tier'
          ));
          privateData.peakElo ??= data.elo;
          pair = { collection: 'playerRatings', privateData, publicData: {
            ...player, rank: rank ?? 0, ...(rank ? { migrationRank: rank } : {}),
            lastRankedAt: activity.get(row.id) ?? cutover,
          } };
          if (preview) seeds.set(row.id, { ...pair.publicData, id: row.id } as Player);
          counts.players++;
        } else if (group === matches) {
          const privateData = Object.fromEntries(Object.entries(data).filter(([key]) => !publicMatchKeys.includes(key)));
          pair = { collection: 'matchRatings', privateData, publicData: publicMatch(data) };
          counts.matches++;
        } else {
          pair = { collection: 'snapshotRatings', privateData: data, publicData: publicSnapshot(data) };
          counts.snapshots++;
        }
        if (apply) await convert(db, row, pair);
      } catch (error) {
        throw new Error('Could not convert ' + row.ref.path, { cause: error });
      }
    }
  }
  if (preview) {
    const rows = rankPlayers([...seeds.values()], now).map(player => {
      const base = seeds.get(player.id)!;
      return {
        playerId: player.id, player: player.name, legacyRank: base.migrationRank ?? null, legacyTier: base.tier,
        baseTier: base.tier, baseLP: base.lp, effectiveRank: player.rank || null,
        effectiveTier: player.rank ? player.tier : null, effectiveLP: player.rank ? player.lp : null,
      };
    });
    preview(rows);
  }
  if (apply) await lock.set({ status: 'complete', cutoverMs: cutover });
  return counts;
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] !== '--project' || !/^[a-z][a-z0-9-]+$/.test(args[1] ?? '') ||
    !(args.length === 2 || (args.length === 3 && args[2] === '--apply'))) {
    throw new Error('Usage: npx tsx scripts/migrate-ladder.ts --project PROJECT_ID [--apply]');
  }
  const projectId = args[1];
  const apply = args[2] === '--apply';
  const app = initializeApp({ projectId });
  try {
    console.log(apply ? 'Applying migration to' : 'Previewing migration for', projectId);
    const preview = apply ? undefined : (rows: PreviewRow[]) => console.table(rows);
    console.log(await migrateLadder(getFirestore(app), apply, Date.now(), preview));
  } finally {
    await deleteApp(app);
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}
