import { unstable_cache } from 'next/cache';
import seed from '@/data/archetypes.json';
import { checkCatalogSize, normalizeCatalog } from '@/lib/archetypeCatalog.mjs';

const catalogUrl = 'https://raw.githubusercontent.com/longtt2705/ygo_leaderboard/archetype-data/archetypes.json';

// Cache only validated snapshots. Failed refreshes leave the last good entry intact.
const getPublishedCatalog = unstable_cache(async () => {
  const response = await fetch(catalogUrl, { cache: 'no-store', signal: AbortSignal.timeout(3500) });
  if (!response.ok) throw new Error(`Catalog returned HTTP ${response.status}.`);
  return checkCatalogSize(normalizeCatalog(await response.json()), seed.length);
}, ['published-archetypes-v1'], { revalidate: 3600 });

export async function GET() {
  try {
    return Response.json(await getPublishedCatalog(), {
      headers: { 'Cache-Control': 'public, max-age=300, s-maxage=3600' },
    });
  } catch {
    return Response.json(seed, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=60' } });
  }
}
