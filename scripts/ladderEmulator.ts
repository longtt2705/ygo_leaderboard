import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { connectFirestoreEmulator } from 'firebase/firestore';

export async function connectLadderEmulator(host: string) {
  assert.match(host, /^127\.0\.0\.1:\d+$/);
  // Each suite installs the project's rules into its own disposable local database.
  const project = 'demo-ladder-' + randomUUID().slice(0, 8);
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = project;
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'demo-key';
  process.env.NEXT_PUBLIC_FIREBASE_APP_ID = 'demo-app';
  const { db } = await import('../src/lib/firebase');
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), { mockUserToken: { sub: 'organizer' } });
  const projectUrl = 'http://' + host + '/v1/projects/' + project + '/databases/(default)/documents';
  const admin = await fetch(projectUrl + '/admins/organizer', { method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: {} }) });
  assert.equal(admin.ok, true, await admin.text());
  const install = await fetch('http://' + host + '/emulator/v1/projects/' + project + ':securityRules', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rules: { files: [{ content: await readFile('firestore.rules', 'utf8') }] } }),
  });
  assert.equal(install.ok, true, await install.text());
  return db;
}
