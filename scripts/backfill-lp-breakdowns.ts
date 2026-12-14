import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { withLpBreakdown } from '../src/lib/lpBreakdown';
import { MatchType, type LadderChange, type LpBreakdown, type Match, type MatchRating } from '../src/types';

const seats = ['player1', 'player2'] as const;

function needsBreakdown(ladder?: LadderChange) {
  return ladder?.before && ladder.after && !ladder.breakdown;
}

export async function backfillLpBreakdowns(db: Firestore, apply = false) {
  const counts = { matches: 0, breakdowns: 0, skippedSeats: 0 };
  const matches = await db.collection('matches').where('ladderVersion', '==', 1)
    .select('matchType', 'winnerId', 'player1Id', 'player2Id', 'player1Ladder', 'player2Ladder').get();
  for (const doc of matches.docs) {
    const match = doc.data() as Match;
    if (match.matchType !== MatchType.RANKED || !match.player1Id || !match.player2Id ||
      match.player1Id === match.player2Id || ![match.player1Id, match.player2Id].includes(match.winnerId)) continue;
    const missing = seats.filter(seat => needsBreakdown(match[`${seat}Ladder`]));
    if (!missing.length) continue;

    // Only read the awarded amounts. No player ratings or current standings are needed.
    const [snapshot] = await db.getAll(db.doc(`matchRatings/${doc.id}`), {
      fieldMask: ['player1EloChange', 'player2EloChange', 'dominantWinBonus', 'streakBonus', 'bountyBonus'],
    });
    const rating = snapshot.data() as MatchRating | undefined;
    const updates: Record<string, LpBreakdown> = {};
    for (const seat of missing) {
      const change = rating?.[`${seat}EloChange`];
      const won = match.winnerId === match[`${seat}Id`];
      const ladder = match[`${seat}Ladder`]!;
      const breakdown = change == null ? undefined : withLpBreakdown(ladder, change, won ? rating : undefined).breakdown;
      if (!breakdown) {
        counts.skippedSeats++;
        continue;
      }
      updates[`${seat}Ladder.breakdown`] = breakdown;
      counts.breakdowns++;
    }
    if (!Object.keys(updates).length) continue;
    counts.matches++;
    if (apply) await doc.ref.update(updates, { lastUpdateTime: doc.updateTime });
  }
  return counts;
}

async function main() {
  const [flag, projectId, mode, ...extra] = process.argv.slice(2);
  if (flag !== '--project' || !/^[a-z][a-z0-9-]+$/.test(projectId ?? '') ||
    (mode !== undefined && mode !== '--apply') || extra.length) {
    throw new Error('Usage: npx tsx scripts/backfill-lp-breakdowns.ts --project PROJECT_ID [--apply]');
  }
  const app = initializeApp({ projectId });
  try {
    console.log(mode ? 'Applying LP breakdowns to' : 'Previewing LP breakdowns for', projectId);
    console.log(await backfillLpBreakdowns(getFirestore(app), mode === '--apply'));
  } finally {
    await deleteApp(app);
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}
