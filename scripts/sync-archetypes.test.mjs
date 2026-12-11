import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { syncArchetypes } from './sync-archetypes.mjs';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'archetype-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return join(directory, 'archetypes.json');
}

test('deduplicates, sorts and cleans the source into a stable snapshot', async t => {
  const output = await fixture(t);
  await writeFile(output, '["Drytron","Power Patron"]');
  const rows = [' Drytron ', 'drytron', '| supports_archetypes    Power Patron', 'Power Patron'];
  const fetchRows = async () => Response.json(rows.map(archetype_name => ({ archetype_name })));
  assert.equal(await syncArchetypes(output, fetchRows), 2);
  const snapshot = await readFile(output, 'utf8');
  assert.deepEqual(JSON.parse(snapshot), ['Drytron', 'Power Patron']);
  await syncArchetypes(output, fetchRows);
  assert.equal(await readFile(output, 'utf8'), snapshot);
});

test('failed syncs leave the previous snapshot untouched', async t => {
  const output = await fixture(t);
  const original = '["A","B","C"]';
  await writeFile(output, original);
  for (const failure of [
    async () => { throw new Error('Source unavailable'); },
    async () => new Response(null, { status: 429 }),
    async () => new Response('<html>'),
    async () => Response.json({ error: 'provider error' }),
    async () => Response.json([]),
    async () => Response.json([{ archetype_name: '' }]),
    async () => Response.json([{ archetype_name: 123 }]),
    async () => Response.json([{ archetype_name: 'A' }]),
  ]) {
    await assert.rejects(syncArchetypes(output, failure));
    assert.equal(await readFile(output, 'utf8'), original);
  }
});

test('uses the seed to guard the first publication against an incomplete source', async t => {
  const output = await fixture(t);
  await assert.rejects(syncArchetypes(output, async () => Response.json([{ archetype_name: 'Drytron' }])), /shrank/);
  await assert.rejects(readFile(output), { code: 'ENOENT' });
});
