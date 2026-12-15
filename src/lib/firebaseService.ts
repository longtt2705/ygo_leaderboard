import { 
  collection, 
  doc, 
  getDocs,
  getCountFromServer,
  getDocsFromServer,
  getDoc, 
  addDoc, 
  updateDoc, 
  deleteDoc,
  deleteField,
  getDocFromServer,
  writeBatch,
  type DocumentData,
  type DocumentSnapshot,
  query, 
  orderBy, 
  limit, 
  where,
  onSnapshot,
  or,
  type Query,
  type QueryDocumentSnapshot,
  type Transaction,
  runTransaction,
  serverTimestamp,
  Timestamp
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { PLACEMENT_MATCHES, rankPlayers } from './utils';
import { fromElo, nextDecayAt, effectiveLadder } from './ladder';
import { getPlayerDecks, getPrimaryDeck } from './decks';
import { summarizeDecks } from './deckPerformance';
import { completedSeasons, seasonFinish } from './playerPerformance';
import {
  Player, Match, PlayerTier, Local, DeckArchetype, Snapshot, SeasonConfig, PlayerRating, MatchType,
  type LadderPosition, type BackgroundFocus, type BackgroundSettings,
} from '@/types';

// Collections
const PLAYERS_COLLECTION = 'players';
const MATCHES_COLLECTION = 'matches';
const LOCALS_COLLECTION = 'locals';
const DECK_ARCHETYPES_COLLECTION = 'deckArchetypes';
const SNAPSHOTS_COLLECTION = 'snapshots';

const versionFilter = where('ladderVersion', '==', 1);
const publicPlayers = query(collection(db, PLAYERS_COLLECTION), versionFilter);
const publicMatches = query(collection(db, MATCHES_COLLECTION), versionFilter);
const publicSnapshots = query(collection(db, SNAPSHOTS_COLLECTION), versionFilter);

function isFirestoreQuotaError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'resource-exhausted';
}

export function ratingForPlayer(player: Pick<Player, 'totalMatches'>, data: DocumentData | undefined): PlayerRating {
  if (data && Number.isSafeInteger(data.elo) && Number.isSafeInteger(data.peakElo)) {
    return {
      elo: data.elo, peakElo: data.peakElo,
      ...(data.catchUpWinsLeft === 1 || data.catchUpWinsLeft === 2 ? { catchUpWinsLeft: data.catchUpWinsLeft } : {}),
      ...(Number.isSafeInteger(data.lastSeasonElo) ? { lastSeasonElo: data.lastSeasonElo } : {}),
      ...(Number.isSafeInteger(data.lastSeasonPeakElo) ? { lastSeasonPeakElo: data.lastSeasonPeakElo } : {}),
    };
  }
  if (data || player.totalMatches !== 0) throw new Error('Player rating is missing or invalid. Check the ladder migration.');
  // An owner-created profile receives its private rating on its first ranked result.
  return { elo: 1200, peakElo: 1200 };
}

export async function getPlayerRating(playerId: string): Promise<PlayerRating> {
  const [rating, player] = await Promise.all([
    getDocFromServer(doc(db, 'playerRatings', playerId)), getDocFromServer(doc(db, PLAYERS_COLLECTION, playerId)),
  ]);
  if (!player.exists()) throw new Error('This player no longer exists.');
  return ratingForPlayer(player.data() as Player, rating.data());
}

export async function createPlayer(playerData: Omit<Player, 'id'>, rating: PlayerRating = { elo: 1200, peakElo: 1200 }): Promise<string> {
  const ref = doc(collection(db, PLAYERS_COLLECTION));
  const batch = writeBatch(db);
  batch.set(ref, { ...playerData, ladderVersion: 1, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  batch.set(doc(db, 'playerRatings', ref.id), rating);
  await batch.commit();
  return ref.id;
}

export async function getPlayer(playerId: string): Promise<Player | null> {
  try {
    const docRef = doc(db, PLAYERS_COLLECTION, playerId);
    const docSnap = await getDoc(docRef);
    
    if (docSnap.exists()) {
      const player = { ...docSnap.data(), id: docSnap.id } as Player;
      return { ...player, ...effectiveLadder(player, Date.now()) };
    }
    return null;
  } catch (error) {
    console.error('Error getting player:', error);
    throw error;
  }
}

export async function getAllPlayers(): Promise<Player[]> {
  try {
    const querySnapshot = await getDocs(publicPlayers);
    
    const allPlayers = querySnapshot.docs.map((doc) => ({
      ...doc.data(),
      id: doc.id
    })) as Player[];
    
    return rankPlayers(allPlayers);
  } catch (error) {
    console.error('Error getting players:', error);
    throw error;
  }
}

export async function updatePlayer(playerId: string, updates: Partial<Player>): Promise<void> {
  try {
    const docRef = doc(db, PLAYERS_COLLECTION, playerId);
    await updateDoc(docRef, {
      ...updates,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    console.error('Error updating player:', error);
    throw error;
  }
}

export async function deletePlayer(playerId: string): Promise<void> {
  try {
    const docRef = doc(db, PLAYERS_COLLECTION, playerId);
    await writeBatch(db).delete(docRef).delete(doc(db, 'playerRatings', playerId)).commit();
  } catch (error) {
    console.error('Error deleting player:', error);
    throw error;
  }
}

// Match CRUD Operations
export async function createMatch(matchData: Omit<Match, 'id'>): Promise<string> {
  try {
    const docRef = await addDoc(collection(db, MATCHES_COLLECTION), {
      ...matchData, ladderVersion: 1,
      date: matchData.date instanceof Date ? Timestamp.fromDate(matchData.date) : matchData.date,
      createdAt: serverTimestamp()
    });
    return docRef.id;
  } catch (error) {
    console.error('Error creating match:', error);
    throw error;
  }
}

function storedDate(value: unknown): Date {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value === 'string' || typeof value === 'number') return new Date(value);
  return new Date(NaN);
}

function readMatch(snapshot: QueryDocumentSnapshot): Match {
  const data = snapshot.data();
  const rawDate = data.date ?? data.createdAt;
  const date = storedDate(rawDate);
  return { ...data, id: snapshot.id, date } as Match;
}

// A Timestamp inequality excludes other Firestore types. Split out the old
// representations so a single ISO import cannot displace the latest games.
const firstTimestamp = new Date('0001-01-01T00:00:00Z');

function legacyDates(source: Query) {
  return query(source, or(
    where('date', '>=', ''),
    where('date', '>=', Number.MIN_SAFE_INTEGER),
    where('date', '==', null),
  ), orderBy('date', 'desc'));
}

function playerHistory(playerId: string) {
  return query(publicMatches, or(
    where('player1Id', '==', playerId), where('player2Id', '==', playerId),
  ));
}

export async function getPlayerDeckPerformance(playerId: string) {
  // Keep undated imports in the all-time totals. Only apply the season filter
  // when the league has recorded a start, comparing legacy dates by instant.
  const [history, season] = await Promise.all([
    getDocsFromServer(playerHistory(playerId)), getDocFromServer(seasonRef),
  ]);
  const start = storedDate(season.data()?.startedAt).getTime();
  const matches = history.docs.map(readMatch);
  return {
    allTime: summarizeDecks(playerId, matches),
    current: Number.isFinite(start)
      ? summarizeDecks(playerId, matches.filter(match => match.date.getTime() >= start))
      : null,
  };
}

export async function getPlayerMatches(playerId: string, limitCount: number = 10): Promise<Match[]> {
  try {
    if (limitCount <= 0) return [];
    const history = playerHistory(playerId);
    const dated = query(history, where('date', '>=', firstTimestamp), orderBy('date', 'desc'));
    // Aggregations can be unavailable while limited document queries still work.
    // Never fall back to downloading the whole history on a quota error.
    const counts = await Promise.all([getCountFromServer(history), getCountFromServer(dated)]).catch(error => {
      if (isFirestoreQuotaError(error)) return null;
      throw error;
    });
    const legacyCount = counts ? counts[0].data().count - counts[1].data().count : null;
    const recent = query(dated, limit(limitCount));
    let rows: QueryDocumentSnapshot[];
    if (legacyCount === null) {
      const [latest, imported] = await Promise.all([
        getDocsFromServer(recent), getDocsFromServer(query(legacyDates(history), limit(limitCount))),
      ]);
      rows = [...latest.docs, ...imported.docs];
    } else {
      const legacy = legacyCount > 0 ? (await getDocs(legacyDates(history))).docs : [];
      // Firestore cannot filter for absent fields. Only histories with missing
      // dates need a full read to recover matches ordered by createdAt.
      rows = legacy.length < legacyCount
        ? (await getDocs(history)).docs
        : [...(await getDocs(recent)).docs, ...legacy];
    }
    return rows.map(readMatch)
      .sort((a, b) => (b.date.getTime() || 0) - (a.date.getTime() || 0))
      .slice(0, limitCount);
  } catch (error) {
    console.error('Error getting player matches:', error);
    throw error;
  }
}

export async function getAllMatches(): Promise<Match[]> {
  try {
    const q = query(
      publicMatches,
      orderBy('date', 'desc')
    );
    const querySnapshot = await getDocs(q);
    
    return querySnapshot.docs.map(readMatch);
  } catch (error) {
    console.error('Error getting matches:', error);
    throw error;
  }
}

// Real-time listeners
export function subscribeToPlayers(callback: (players: Player[]) => void, onError?: (error: Error) => void) {
  let roster: Player[] | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function emit() {
    if (!roster) return;
    clearTimeout(timer);
    const now = Date.now();
    callback(rankPlayers(roster, now));
    const deadlines = roster.map(player => nextDecayAt(player, now)).filter((at): at is number => at !== null);
    if (deadlines.length) timer = setTimeout(emit, Math.min(Math.min(...deadlines) - now, 2_147_483_647));
  }
  const unsubscribe = onSnapshot(publicPlayers, snapshot => {
    roster = snapshot.docs.map(row => ({ ...row.data(), id: row.id }) as Player);
    emit();
  }, onError);
  if (typeof window !== 'undefined') window.addEventListener('focus', emit);
  return () => {
    unsubscribe();
    clearTimeout(timer);
    if (typeof window !== 'undefined') window.removeEventListener('focus', emit);
  };
}

export function subscribeToPlayerMatches(playerId: string, callback: (matches: Match[]) => void) {
  const q = query(
    publicMatches,
    where('player1Id', '==', playerId),
    orderBy('date', 'desc'),
    limit(10)
  );
  
  return onSnapshot(q, (querySnapshot) => {
    callback(querySnapshot.docs.map(readMatch));
  });
}

// User-specific operations
type PlayerBackground = Pick<Player, 'backgroundImageUrl' | 'backgroundSettings'>;
type ProfileFields = Pick<Player, 'name' | 'decks' | 'locals'> & PlayerBackground & { avatar?: string };

function editableProfileFields(fields: ProfileFields) {
  const decks = getPlayerDecks(fields);
  const mainDeck = decks.find(deck => deck.isMain)?.archetypeName;
  const name = fields.name.trim();
  if (!name || !mainDeck) throw new Error('Enter a display name and a primary deck.');
  return {
    name, decks, mainDeck, locals: fields.locals,
    avatar: fields.avatar || '',
  };
}

function ownsProfile(uid: string, playerId: string, owner: string | undefined) {
  return owner ? owner === uid : playerId === uid;
}

export class PlayerEditConflict extends Error {}

function focusFields(focus?: BackgroundFocus) {
  if (!focus) return {};
  const { x, y, zoom } = focus;
  return { focus: { x, y, ...(zoom !== undefined && { zoom }) } };
}

// Normalize nested keys in a stable order so equivalent Firestore maps compare equally.
export function playerBackground(fields: PlayerBackground, original?: PlayerBackground): PlayerBackground {
  const backgroundImageUrl = (fields.backgroundImageUrl ?? original?.backgroundImageUrl)?.trim() || '';
  const inherit = fields.backgroundSettings === undefined;
  const settings = inherit ? original?.backgroundSettings : fields.backgroundSettings;
  // A different shared image invalidates its previous focal point, never the per-view art.
  const keepFocus = backgroundImageUrl && (!inherit || backgroundImageUrl === original?.backgroundImageUrl?.trim());
  const backgroundSettings: BackgroundSettings = keepFocus ? focusFields(settings?.focus) : {};
  for (const view of ['card', 'detail', 'standings'] as const) {
    const image = settings?.variants?.[view];
    if (!image?.url.trim()) continue;
    backgroundSettings.variants ??= {};
    backgroundSettings.variants[view] = { url: image.url.trim(), ...focusFields(image.focus) };
  }
  return backgroundSettings.focus || backgroundSettings.variants
    ? { backgroundImageUrl, backgroundSettings } : { backgroundImageUrl };
}

interface BackgroundEdit {
  updates: PlayerBackground;
  needsUpdate(current: PlayerBackground): boolean;
}

// Compare the shared image, per-view overrides and their focus points as a single edit.
export function backgroundEdit(original: Player, fields: PlayerBackground): BackgroundEdit | null {
  const before = JSON.stringify(playerBackground(original));
  const updates = playerBackground(fields, original);
  const after = JSON.stringify(updates);
  if (before === after) return null;
  if (original.backgroundSettings && !updates.backgroundSettings) updates.backgroundSettings = null;
  return {
    updates,
    needsUpdate(current) {
      const live = JSON.stringify(playerBackground(current));
      if (live === after) return false;
      if (live !== before) {
        throw new PlayerEditConflict('This player’s background changed while the form was open. Reload the player to review it.');
      }
      return true;
    },
  };
}

export function playerSaveError(error: unknown): string {
  if (isFirestoreQuotaError(error)) {
    return 'Firestore reached its quota. Keep this form open or copy the image URLs before closing it, then retry the save later.';
  }
  return error instanceof Error ? error.message : 'Could not save the player profile.';
}

// Keep the usual atomic check unless Firestore rejects the transaction read.
// A background is independent of the match record and private rating.
export async function savePlayerBackground(playerId: string, edit: BackgroundEdit, ownerUid?: string) {
  const ref = doc(db, PLAYERS_COLLECTION, playerId);
  function needsUpdate(snapshot: DocumentSnapshot) {
    if (!snapshot.exists()) throw new Error('This player has been deleted.');
    if (ownerUid && !ownsProfile(ownerUid, snapshot.id, snapshot.data().userId)) {
      throw new Error('This player is no longer linked to your account. Reload your profile.');
    }
    return edit.needsUpdate(snapshot.data());
  }

  // Stop the SDK from retrying a quota failure. Never retry a failed write.
  const readQuota = new Error('Background transaction read quota exceeded');
  try {
    await runTransaction(db, async transaction => {
      const current = await transaction.get(ref).catch(error => {
        if (isFirestoreQuotaError(error)) throw readQuota;
        throw error;
      });
      if (needsUpdate(current)) transaction.update(ref, { ...edit.updates, updatedAt: serverTimestamp() });
    });
  } catch (error) {
    if (error !== readQuota) throw error;
    if (needsUpdate(await getDocFromServer(ref))) {
      await updatePlayer(playerId, edit.updates);
    }
  }
}

export async function getPlayerByUserId(userId: string): Promise<Player | null> {
  if (!userId) return null;
  const linked = await getDocs(query(publicPlayers, where('userId', '==', userId), limit(2)));
  if (linked.size > 1) throw new Error('Multiple player records are linked to this account. Open Manage players to review the roster.');
  if (!linked.empty) {
    const player = linked.docs[0];
    return { ...player.data(), id: player.id } as Player;
  }

  // Early profiles used the Firebase UID as the document ID without setting userId.
  const legacy = await getDoc(doc(db, PLAYERS_COLLECTION, userId));
  if (!legacy.exists()) return null;
  if (!ownsProfile(userId, legacy.id, legacy.data().userId)) {
    throw new Error('This profile record is already linked to a different account. Open Manage players to review the roster.');
  }
  return { ...legacy.data(), id: legacy.id } as Player;
}

export async function createPlayerProfile(userId: string, fields: ProfileFields): Promise<string> {
  const newPlayer: Omit<Player, 'id'> = {
    ...editableProfileFields(fields),
    ...playerBackground(fields),
    userId,
    ladderVersion: 1,
    lp: 0,
    tier: PlayerTier.SILVER,
    wins: 0,
    losses: 0,
    winRate: 0,
    totalMatches: 0,
    streak: 0,
    rank: 0,
    recentMatches: [],
  };
  if (!userId) return createPlayer(newPlayer); // An admin registering an unlinked duelist.
  if (auth.currentUser?.uid !== userId) throw new Error('Sign in with the account for this profile.');
  const existing = await getPlayerByUserId(userId);
  if (existing) return existing.id;

  // Concurrent registrations by one account share a document, even across browser tabs.
  const ref = doc(db, PLAYERS_COLLECTION, userId);
  await runTransaction(db, async transaction => {
    const current = await transaction.get(ref);
    if (current.exists()) {
      if (!ownsProfile(userId, current.id, current.data().userId)) throw new Error('This player is linked to a different account.');
      return;
    }
    transaction.set(ref, { ...newPlayer, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  });
  return ref.id;
}

export async function updateMyPlayerProfile(player: Player, fields: ProfileFields): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in to edit your profile.');
  const updates = editableProfileFields(fields);
  const background = backgroundEdit(player, fields);
  if (updates.name === player.name.trim() && updates.avatar === (player.avatar || '') &&
      JSON.stringify(updates.decks) === JSON.stringify(getPlayerDecks(player)) &&
      JSON.stringify(updates.locals) === JSON.stringify(player.locals ?? [])) {
    if (background) await savePlayerBackground(player.id, background, uid);
    return;
  }
  const ref = doc(db, PLAYERS_COLLECTION, player.id);
  await runTransaction(db, async transaction => {
    const current = await transaction.get(ref);
    if (!current.exists() || !ownsProfile(uid, current.id, current.data().userId)) {
      throw new Error('This player is no longer linked to your account. Reload your profile.');
    }
    const artwork = background?.needsUpdate(current.data()) ? background.updates : {};
    transaction.update(ref, { ...updates, ...artwork, updatedAt: serverTimestamp() });
  });
}

// Local CRUD Operations
export async function createLocal(localData: Omit<Local, 'id'>): Promise<string> {
  try {
    const docRef = await addDoc(collection(db, LOCALS_COLLECTION), {
      ...localData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return docRef.id;
  } catch (error) {
    console.error('Error creating local:', error);
    throw error;
  }
}

export async function getAllLocals(): Promise<Local[]> {
  try {
    const q = query(collection(db, LOCALS_COLLECTION), orderBy('name', 'asc'));
    const querySnapshot = await getDocs(q);
    
    return querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as Local[];
  } catch (error) {
    console.error('Error getting locals:', error);
    throw error;
  }
}

export async function updateLocal(localId: string, updates: Partial<Local>): Promise<void> {
  try {
    const docRef = doc(db, LOCALS_COLLECTION, localId);
    await updateDoc(docRef, {
      ...updates,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    console.error('Error updating local:', error);
    throw error;
  }
}

export async function deleteLocal(localId: string): Promise<void> {
  try {
    const docRef = doc(db, LOCALS_COLLECTION, localId);
    await deleteDoc(docRef);
  } catch (error) {
    console.error('Error deleting local:', error);
    throw error;
  }
}

// Deck Archetype CRUD Operations
export async function createDeckArchetype(archetypeData: Omit<DeckArchetype, 'id'>): Promise<string> {
  try {
    const key = encodeURIComponent(archetypeData.name.trim().normalize('NFC').toLowerCase());
    const docRef = doc(db, DECK_ARCHETYPES_COLLECTION, `name-${key}`);
    await runTransaction(db, async transaction => {
      if ((await transaction.get(docRef)).exists()) {
        throw new Error('This archetype was already saved. Reload the page to edit its artwork.');
      }
      transaction.set(docRef, {
        ...archetypeData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    });
    return docRef.id;
  } catch (error) {
    console.error('Error creating deck archetype:', error);
    throw error;
  }
}

export async function getAllDeckArchetypes(): Promise<DeckArchetype[]> {
  try {
    const q = query(collection(db, DECK_ARCHETYPES_COLLECTION), orderBy('name', 'asc'));
    const querySnapshot = await getDocs(q);
    
    return querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as DeckArchetype[];
  } catch (error) {
    console.error('Error getting deck archetypes:', error);
    throw error;
  }
}

export async function updateDeckArchetype(archetypeId: string, updates: Partial<DeckArchetype>): Promise<void> {
  try {
    const docRef = doc(db, DECK_ARCHETYPES_COLLECTION, archetypeId);
    await updateDoc(docRef, {
      ...updates,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    console.error('Error updating deck archetype:', error);
    throw error;
  }
}

export async function deleteDeckArchetype(archetypeId: string): Promise<void> {
  try {
    const docRef = doc(db, DECK_ARCHETYPES_COLLECTION, archetypeId);
    await deleteDoc(docRef);
  } catch (error) {
    console.error('Error deleting deck archetype:', error);
    throw error;
  }
}

// Utility function to get local names by IDs
export async function getLocalsByIds(localIds: string[]): Promise<{ [key: string]: string }> {
  try {
    if (localIds.length === 0) return {};
    
    const localMap: { [key: string]: string } = {};
    const locals = await getAllLocals();
    
    locals.forEach(local => {
      if (localIds.includes(local.id)) {
        localMap[local.id] = local.name;
      }
    });
    
    return localMap;
  } catch (error) {
    console.error('Error getting locals by IDs:', error);
    return {};
  }
}

// Firestore's web transaction API reads individual documents. Watch each current
// player so concurrent match entries trigger a retry before a repair or rollover commits.
export async function readPlayersForUpdate(transaction: Transaction): Promise<Player[]> {
  const roster = await getDocsFromServer(publicPlayers);
  const players = await Promise.all(roster.docs.map(player => transaction.get(player.ref)));
  return players.filter(player => player.exists()).map(player => ({ ...player.data(), id: player.id }) as Player);
}

export async function recalculateRankings(): Promise<void> {
  await runTransaction(db, async transaction => {
    const players = await readPlayersForUpdate(transaction);
    const storedRanks = new Map(players.map(player => [player.id, player.rank]));
    for (const player of rankPlayers(players)) {
      if (storedRanks.get(player.id) !== player.rank) {
        transaction.update(doc(db, PLAYERS_COLLECTION, player.id), { rank: player.rank });
      }
    }
  });
}

const seasonRef = doc(db, 'settings', 'currentSeason');

const isoDateMatches = query(publicMatches, where('date', '>=', ''), where('date', '<=', '\uf8ff'));

async function countMatchesSince(start?: Timestamp): Promise<number> {
  const [current, legacy] = await Promise.all([
    getCountFromServer(query(publicMatches, where('date', '>=', start ?? firstTimestamp))),
    getDocsFromServer(start ? isoDateMatches : legacyDates(publicMatches)),
  ]);
  // Compare ISO dates by instant and exclude malformed imports as in matchesSince.
  const cutoff = start?.toMillis() ?? -Infinity;
  return current.data().count + legacy.docs.filter(row => readMatch(row).date.getTime() >= cutoff).length;
}

async function matchesSince(start?: Timestamp): Promise<Match[]> {
  const source = publicMatches;
  // Timestamp inequalities don't match string values. Older imports can contain
  // ISO dates with offsets, so compare their parsed instants instead of strings.
  const queries = start
    ? [query(source, where('date', '>=', start)), isoDateMatches]
    : [query(source, orderBy('date', 'desc'))];
  const results = await Promise.all(queries.map(q => getDocsFromServer(q)));
  const entries = new Map<string, { match: Match; time: number }>();
  for (const result of results) {
    for (const row of result.docs) {
      const match = readMatch(row);
      const raw = row.get('date');
      const time = raw instanceof Timestamp ? raw.toMillis() : match.date.getTime();
      if (Number.isFinite(time) && (!start || time >= start.toMillis())) {
        entries.set(row.id, { match, time });
      }
    }
  }
  return [...entries.values()].sort((a, b) => b.time - a.time || b.match.id.localeCompare(a.match.id)).map(entry => entry.match);
}

export class SeasonStartRequired extends Error {
  constructor() {
    super('This league has earlier seasons. Enter the start of the current season to sync its results.');
  }
}

async function getSeasonState(allowUnknownBoundary: boolean, roster?: Player[]) {
  const [state, players] = await Promise.all([getDoc(seasonRef).catch(error => {
    if (allowUnknownBoundary && error.code === 'permission-denied') return null;
    throw error;
  }), roster ?? getAllPlayers()]);
  const start = state?.data()?.startedAt as Timestamp | undefined;
  const allTime = !state || (!start && players.some(player => player.lastSeasonTier != null || player.lastSeasonRank != null));
  return { players, start, allTime, seasonName: (state?.data()?.name as string | undefined) ?? null };
}

export async function getLeaderboardSummary(roster: Player[]) {
  const { start, allTime, seasonName } = await getSeasonState(true, roster);
  return { matchCount: await countMatchesSince(start), allTime, seasonName };
}

export async function getCurrentSeasonDetails(allowUnknownBoundary = false, roster?: Player[]) {
  const { players, start, allTime, seasonName } = await getSeasonState(allowUnknownBoundary, roster);
  const matches = await matchesSince(start);
  return { players, matchCount: matches.length, allTime, seasonName,
    startDate: allTime ? null : start?.toDate() ?? matches.at(-1)?.date ?? new Date() };
}

export async function syncPlayerStats(legacyStart?: Date): Promise<void> {
  if (legacyStart && (!Number.isFinite(legacyStart.getTime()) || legacyStart > new Date())) {
    throw new Error('Enter a valid season start in the past.');
  }
  await runTransaction(db, async transaction => {
    const [season, players] = await Promise.all([transaction.get(seasonRef), readPlayersForUpdate(transaction)]);
    let start = season.data()?.startedAt as Timestamp | undefined;
    if (!start && legacyStart) start = Timestamp.fromDate(legacyStart);
    if (!start && players.some(player => player.lastSeasonTier != null || player.lastSeasonRank != null)) throw new SeasonStartRequired();
    const matches = await matchesSince(start);
    const stats = new Map(players.map(player => [player.id, {
      wins: 0, losses: 0, streak: 0, latestRankedAt: 0, position: null as LadderPosition | null,
    }]));
    // Legacy match records without a type contributed to the original season counters.
    for (const match of matches.reverse()) {
      if ((match.matchType && match.matchType !== MatchType.RANKED) ||
          match.player1Id === match.player2Id || ![match.player1Id, match.player2Id].includes(match.winnerId)) continue;
      for (const id of [match.player1Id, match.player2Id]) {
        const row = stats.get(id);
        if (!row) continue;
        if (match.matchType === MatchType.RANKED) row.latestRankedAt = match.date.getTime();
        const change = id === match.player1Id ? match.player1Ladder : match.player2Ladder;
        if (change?.after) row.position = change.after;
        if (id === match.winnerId) {
          row.wins++;
          row.streak = Math.max(0, row.streak) + 1;
        } else {
          row.losses++;
          row.streak = Math.min(0, row.streak) - 1;
        }
      }
    }
    const updates = await Promise.all(players.map(async player => {
      const { wins, losses, streak, latestRankedAt, position } = stats.get(player.id)!;
      const totalMatches = wins + losses;
      const qualified = player.totalMatches < PLACEMENT_MATCHES && totalMatches >= PLACEMENT_MATCHES;
      const correction: Partial<Player> = {};
      if (qualified || (player.totalMatches === 0 && totalMatches > 0)) {
        const ref = doc(db, 'playerRatings', player.id);
        const stored = await transaction.get(ref);
        const rating = ratingForPlayer(player, stored.data());
        if (qualified) Object.assign(correction, position ?? fromElo(rating.elo), {
          lastRankedAt: latestRankedAt || player.lastRankedAt || Date.now(),
        });
        return { player, stats: { wins, losses, totalMatches, streak, ...correction }, init: stored.exists() ? null : { ref, rating } };
      }
      return { player, stats: { wins, losses, totalMatches, streak }, init: null };
    }));
    const ranked = rankPlayers(updates.map(({ player, stats }) => ({ ...player, ...stats })));
    const ranks = new Map(ranked.map(player => [player.id, player.rank]));
    for (const { player, stats, init } of updates) {
      if (init) transaction.set(init.ref, init.rating);
      transaction.update(doc(db, PLAYERS_COLLECTION, player.id), {
        ...stats, winRate: stats.totalMatches ? Math.round(stats.wins * 100 / stats.totalMatches) : 0, rank: ranks.get(player.id),
      });
    }
    if (start && !season.data()?.startedAt) transaction.set(seasonRef, { startedAt: start }, { merge: true });
  });
}

function snapshotData(players: Player[], name: string, start: Date, end: Date, totalMatches: number) {
  const counts = new Map<string, number>();
  for (const player of players) {
    const deck = getPrimaryDeck(player)?.archetypeName;
    if (deck) counts.set(deck, (counts.get(deck) ?? 0) + 1);
  }
  return {
    name, startDate: Timestamp.fromDate(start), endDate: Timestamp.fromDate(end), createdAt: serverTimestamp(),
    ladderVersion: 1, totalPlayers: players.length,
    players: players.map(player => {
      // Each snapshot contains this season only, not copies of every past finish.
      const entry = { ...player };
      delete entry.career;
      delete entry.seasonStats;
      delete entry.seasonHistory;
      return entry;
    }),
    metadata: {
      totalMatches,
      mostPlayedDeck: [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Unknown',
    },
  };
}

async function readRatingsForUpdate(transaction: Transaction, players: Player[]) {
  return Promise.all(players.map(async player => {
    const ref = doc(db, 'playerRatings', player.id);
    const snapshot = await transaction.get(ref);
    return { ref, id: player.id, rating: ratingForPlayer(player, snapshot.data()) };
  }));
}

export async function createSnapshot(input: { name: string; startDate: Date; endDate: Date }): Promise<string> {
  const ref = doc(collection(db, SNAPSHOTS_COLLECTION));
  await runTransaction(db, async transaction => {
    const players = await readPlayersForUpdate(transaction);
    const matches = await matchesSince(Timestamp.fromDate(input.startDate));
    const count = matches.filter(match => match.date <= input.endDate).length;
    const ratings = await readRatingsForUpdate(transaction, players);
    transaction.set(ref, snapshotData(rankPlayers(players, input.endDate.getTime()), input.name, input.startDate, input.endDate, count));
    transaction.set(doc(db, 'snapshotRatings', ref.id), { players: ratings.map(({ id, rating }) => ({ id, ...rating })) });
  });
  return ref.id;
}

function readSnapshot(snapshot: QueryDocumentSnapshot): Snapshot {
  const data = snapshot.data();
  return {
    ...data, id: snapshot.id,
    startDate: storedDate(data.startDate), endDate: storedDate(data.endDate), createdAt: storedDate(data.createdAt),
    players: (data.players ?? []).map((player: Player) => ({
      ...player, recentMatches: (player.recentMatches ?? []).map(match => ({ ...match, date: storedDate(match.date) })),
    })),
  } as Snapshot;
}

export async function getAllSnapshots(): Promise<Snapshot[]> {
  const archive = await getDocs(query(publicSnapshots, orderBy('createdAt', 'desc')));
  return archive.docs.map(readSnapshot);
}

export async function getSnapshot(snapshotId: string): Promise<Snapshot | null> {
  const snapshot = await getDoc(doc(db, SNAPSHOTS_COLLECTION, snapshotId));
  return snapshot.exists() ? readSnapshot(snapshot) : null;
}

export async function deleteSnapshot(snapshotId: string): Promise<void> {
  try {
    const docRef = doc(db, SNAPSHOTS_COLLECTION, snapshotId);
    await writeBatch(db).delete(docRef).delete(doc(db, 'snapshotRatings', snapshotId)).commit();
  } catch (error) {
    console.error('Error deleting snapshot:', error);
    throw error;
  }
}

export async function getCurrentSeasonNumber(): Promise<number> {
  const season = await getDoc(seasonRef);
  return season.data()?.number ?? 1;
}

export async function createSeasonSnapshot(config: SeasonConfig): Promise<string> {
  return createSnapshot({ name: config.seasonName, startDate: config.startDate, endDate: config.endDate ?? new Date() });
}

export async function resetAllPlayersToDefault(): Promise<void> {
  await startNewSeason({ preservePeakElo: false });
}

export async function resetSeasonData(config: SeasonConfig): Promise<void> {
  await startNewSeason(config);
}

// Save the archive, previous-season standings, reset records and season boundary together.
export async function startNewSeason(
  config: Partial<SeasonConfig> = {}, createSnapshotFirst = false,
): Promise<{ snapshotId?: string }> {
  const archive = createSnapshotFirst ? doc(collection(db, SNAPSHOTS_COLLECTION)) : null;
  const expectedSeason = await getDoc(seasonRef);
  await runTransaction(db, async transaction => {
    const [season, roster] = await Promise.all([transaction.get(seasonRef), readPlayersForUpdate(transaction)]);
    if (season.data()?.number !== expectedSeason.data()?.number) {
      throw new Error('Another season transition finished. Refresh the standings before starting a new season.');
    }
    const end = config.endDate ?? new Date();
    const players = rankPlayers(roster, end.getTime());
    const ratings = await readRatingsForUpdate(transaction, players);
    const seasonNumber = Math.max(season.data()?.number ?? config.seasonNumber ?? 1,
      ...players.map(player => (player.seasonHistory?.at(-1)?.number ?? 0) + 1));
    const archiveName = season.data()?.name || `Season ${seasonNumber}`;
    if (archive) {
      const previousStart = season.data()?.startedAt as Timestamp | undefined;
      const start = previousStart?.toDate() ?? config.startDate;
      if (!start) throw new SeasonStartRequired();
      if (!Number.isFinite(start.getTime()) || start > (config.endDate ?? new Date())) {
        throw new Error('The start of the archived season must precede its end.');
      }
      const matches = await matchesSince(previousStart ?? Timestamp.fromDate(start));
      const count = config.endDate ? matches.filter(match => match.date <= end).length : matches.length;
      transaction.set(archive, { ...snapshotData(players, archiveName, start, end, count), number: seasonNumber,
        endDate: config.endDate ? Timestamp.fromDate(end) : serverTimestamp() });
      transaction.set(doc(db, 'snapshotRatings', archive.id), { players: ratings.map(({ id, rating }) => ({ id, ...rating })) });
    }
    const elo = config.resetElo ?? 1200;
    const startingPosition = fromElo(elo, config.resetTier);
    for (const [index, player] of players.entries()) {
      const { ref, rating } = ratings[index];
      const peak = Math.max(rating.peakElo, rating.elo);
      const seasonHistory = [...completedSeasons(player, 'Earlier season')];
      if (player.totalMatches > 0) {
        seasonHistory.push({
          ...seasonFinish(player, archiveName, archive?.id ?? `season-${seasonNumber}`),
          number: seasonNumber,
          ...(player.seasonStats && { headToHead: player.seasonStats }),
        });
      }
      transaction.set(ref, { elo, peakElo: config.preservePeakElo === false ? elo : Math.max(peak, elo),
        lastSeasonElo: rating.elo, lastSeasonPeakElo: peak, catchUpWinsLeft: deleteField(),
        seasonOpponents: deleteField() }, { merge: true });
      transaction.update(doc(db, PLAYERS_COLLECTION, player.id), {
        ...(seasonHistory.length > (player.seasonHistory?.length ?? 0) && { seasonHistory }),
        seasonStats: deleteField(),
        ...startingPosition, wins: 0, losses: 0, winRate: 0, totalMatches: 0,
        rank: 0, streak: 0, lastRankedAt: deleteField(), migrationRank: deleteField(),
        recentMatches: [], lastSeasonTier: player.rank > 0 ? player.tier : deleteField(), lastSeasonRank: player.rank,
        updatedAt: serverTimestamp(),
      });
    }
    transaction.set(seasonRef, { number: seasonNumber + 1, name: config.seasonName?.trim() || `Season ${seasonNumber + 1}`, startedAt: serverTimestamp() });
  });
  return archive ? { snapshotId: archive.id } : {};
}
