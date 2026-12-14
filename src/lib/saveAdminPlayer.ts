import { deleteField, doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import type { Player } from '@/types';
import { getPlayerDecks } from './decks';
import { db } from './firebase';
import { backgroundEdit, createPlayer, playerBackground, PlayerEditConflict, ratingForPlayer, savePlayerBackground } from './firebaseService';
import { fromElo } from './ladder';
import { PLACEMENT_MATCHES } from './utils';

type PublicSettings = Pick<Player, 'name' | 'decks' | 'wins' | 'losses' | 'avatar' | 'locals'>;
type Settings = PublicSettings & Pick<Player, 'backgroundSettings'> & { backgroundImageUrl: string; elo?: number };

function playerSettings(player: Player | Settings): PublicSettings {
  return {
    name: player.name.trim(),
    decks: getPlayerDecks(player),
    wins: player.wins,
    losses: player.losses,
    avatar: player.avatar || '',
    locals: player.locals ?? [],
  };
}

function matchRecord(wins: number, losses: number) {
  const totalMatches = wins + losses;
  if (!Number.isSafeInteger(totalMatches)) throw new Error('Total matches must be a safe whole number.');
  return { totalMatches, winRate: totalMatches ? Math.round(100 * wins / totalMatches) : 0 };
}

export { PlayerEditConflict };

export async function saveAdminPlayer(original: Player | null, values: Settings, originalRating?: number): Promise<boolean> {
  const settings = playerSettings(values);
  const mainDeck = settings.decks.find(deck => deck.isMain)?.archetypeName;
  if (!settings.name || !mainDeck) throw new Error('Enter a name and a primary deck.');
  if (values.elo !== undefined && !Number.isSafeInteger(values.elo)) throw new Error('Enter a whole-number Elo.');
  for (const count of [settings.wins, settings.losses]) {
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('Wins and losses must be nonnegative whole numbers.');
  }

  if (!original) {
    const elo = values.elo ?? 1200;
    const record = matchRecord(settings.wins, settings.losses);
    await createPlayer({
      ...settings, ...playerBackground(values), mainDeck, ...record, ...fromElo(elo), ladderVersion: 1,
      ...(record.totalMatches ? { lastRankedAt: Date.now() } : {}), streak: 0, rank: 0, recentMatches: [],
    }, { elo, peakElo: elo });
    return record.totalMatches >= PLACEMENT_MATCHES;
  }

  const previous = playerSettings(original);
  const keys = Object.keys(settings) as (keyof PublicSettings)[];
  const changed = keys.filter(key => JSON.stringify(settings[key]) !== JSON.stringify(previous[key]));
  const background = backgroundEdit(original, values);
  const editRating = values.elo !== undefined && values.elo !== originalRating;
  if (!changed.length && !editRating) {
    if (background) await savePlayerBackground(original.id, background);
    return false;
  }
  const ref = doc(db, 'players', original.id);
  const ratingRef = doc(db, 'playerRatings', original.id);
  return runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('This player has been deleted.');
    const live = snapshot.data() as Player;
    const latest = playerSettings(live);
    for (const key of changed) {
      if (JSON.stringify(latest[key]) !== JSON.stringify(previous[key])) {
        throw new PlayerEditConflict('This player’s ' + key + ' changed while the form was open. Reload the player to review the latest values.');
      }
    }
    const updates: Partial<Player> = Object.fromEntries(changed.map(key => [key, settings[key]]));
    if (background?.needsUpdate(live)) Object.assign(updates, background.updates);
    if (updates.decks) updates.mainDeck = mainDeck;
    if (updates.wins !== undefined || updates.losses !== undefined) {
      Object.assign(updates, matchRecord(updates.wins ?? live.wins, updates.losses ?? live.losses));
    }
    const wasRanked = live.totalMatches >= PLACEMENT_MATCHES;
    const totalMatches = updates.totalMatches ?? live.totalMatches;
    const isRanked = totalMatches >= PLACEMENT_MATCHES;
    // A self-registered player starts with an implicit rating until their first recorded game.
    const initializeRating = live.totalMatches === 0 && totalMatches > 0;
    if (editRating || initializeRating || (!wasRanked && isRanked)) {
      const rating = ratingForPlayer(live, (await transaction.get(ratingRef)).data());
      if (editRating && originalRating !== rating.elo) {
        throw new PlayerEditConflict('The Elo changed while this form was open. Open the rating details again.');
      }
      const elo = editRating ? values.elo! : rating.elo;
      if (!wasRanked && isRanked) {
        Object.assign(updates, fromElo(elo));
        updates.lastRankedAt = live.lastRankedAt ?? Date.now();
      }
      if (editRating || initializeRating || rating.catchUpWinsLeft) {
        transaction.set(ratingRef, {
          elo, peakElo: Math.max(rating.peakElo, elo), catchUpWinsLeft: deleteField(),
        }, { merge: true });
      }
    }
    if (Object.keys(updates).length) transaction.update(ref, { ...updates, updatedAt: serverTimestamp() });
    return wasRanked !== isRanked;
  });
}
