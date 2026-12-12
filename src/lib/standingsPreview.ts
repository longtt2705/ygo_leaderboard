import { createHash } from 'node:crypto';
import type { DeckArchetype, Local, Match, Player, Snapshot } from '@/types';

const expiresAt = Date.parse('2026-12-12T15:00:00+07:00');
const source = 'https://ygoleaderoard--standings-91587d3ad1-0e0ddfbp.web.app/standings.json';
const digest = 'f8868dedd4b60538c00a6ddf349a0c1f5c04c7ddec11d730e6b69786ea1931bd';

export interface StandingsPreview {
  players: Player[];
  matchCount: number;
  allTime: boolean;
  seasonName: string | null;
  snapshots: Snapshot[];
  locals: Local[];
  archetypes: DeckArchetype[];
  history: Record<string, Match[]>;
}

// Only the sanitized, frozen public view is available during the cutover.
export async function getStandingsPreview() {
  if (process.env.VERCEL_ENV !== 'production' || Date.now() >= expiresAt) return null;
  try {
    const response = await fetch(source, { cache: 'force-cache', signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('Preview unavailable');
    const bytes = await response.text();
    if (createHash('sha256').update(bytes).digest('hex') !== digest) {
      throw new Error('Preview checksum mismatch');
    }
    if (Date.now() >= expiresAt) return null;
    const preview: StandingsPreview = JSON.parse(bytes, (key, value) =>
      ['date', 'startDate', 'endDate', 'createdAt'].includes(key) ? new Date(value) : value
    );
    return { ...preview, expiresAt };
  } catch (error) {
    console.error('Failed to load temporary standings', error);
    return null;
  }
}
