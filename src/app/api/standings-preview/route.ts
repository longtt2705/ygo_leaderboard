import { getStandingsPreview } from '@/lib/standingsPreview';

export const dynamic = 'force-dynamic';

export async function GET() {
  const preview = await getStandingsPreview();
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!preview) return new Response(null, { status: 204, headers });
  const { players, matchCount, allTime, seasonName, snapshots, archetypes, expiresAt } = preview;
  return Response.json({ players, matchCount, allTime, seasonName, snapshots, archetypes, expiresAt }, { headers });
}
