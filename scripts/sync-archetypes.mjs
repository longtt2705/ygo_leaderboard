import { readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkCatalogSize, normalizeCatalog } from '../src/lib/archetypeCatalog.mjs';

const source = 'https://db.ygoprodeck.com/api/v7/archetypes.php';
const seed = new URL('../src/data/archetypes.json', import.meta.url);

export async function syncArchetypes(outputPath, fetchCatalog = fetch) {
  const response = await fetchCatalog(source, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`YGOPRODeck returned HTTP ${response.status}.`);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('Invalid YGOPRODeck catalog.');
  // Some upstream rows have a leaked wiki field prefix alongside the actual name.
  const names = normalizeCatalog(rows.map(row => row?.archetype_name?.replace(/^\|\s*supports_archetypes\s+/, '')));

  const previous = await readFile(outputPath, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return readFile(seed, 'utf8');
  });
  checkCatalogSize(names, normalizeCatalog(JSON.parse(previous)).length);
  const snapshot = JSON.stringify(names, null, 2) + '\n';
  const temporaryPath = `${outputPath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, snapshot);
  await rename(temporaryPath, outputPath);
  return names.length;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const output = process.argv[2];
  if (!output) throw new Error('Usage: node scripts/sync-archetypes.mjs <output.json>');
  console.log(`Verified ${await syncArchetypes(output)} archetypes.`);
}
