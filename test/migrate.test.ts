import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { UNCLASSIFIED } from '../src/constants';
import { migrateNotesToRepositories, repositoryForBranch } from '../src/git/migrate';
import type { GitRepositoryInfo, NoteDocument } from '../src/types';
import { tempDir, testStore } from './helpers';

const web: GitRepositoryInfo = {
  id: 'file:///workspace/web-app',
  name: 'web-app',
  path: '/workspace/web-app',
  headName: 'feature/login',
  branches: ['feature/login', 'main'],
};
const api: GitRepositoryInfo = {
  id: 'file:///workspace/api-service',
  name: 'api-service',
  path: '/workspace/api-service',
  headName: 'main',
  branches: ['main', 'feature/login'],
};
const docs: GitRepositoryInfo = {
  id: 'file:///workspace/docs-site',
  name: 'docs-site',
  path: '/workspace/docs-site',
  headName: 'main',
  branches: ['main'],
};

test('one repository attaches every branch-scoped note to that repository', () => {
  const document = legacyDoc([
    note('a', 'feature/login'),
    note('b', UNCLASSIFIED),
  ]);
  const migrated = migrateNotesToRepositories(document, [web]);
  assert.equal(migrated.document.version, 2);
  assert.equal(migrated.document.notes[0]?.repository, web.id);
  assert.equal(migrated.document.notes[1]?.scope, UNCLASSIFIED);
  assert.equal(migrated.document.notes[1]?.repository, undefined);
});

test('several repositories attach a note only when exactly one local branch matches', () => {
  assert.equal(repositoryForBranch('feature/login', [web, docs]), web.id);
  assert.equal(repositoryForBranch('feature/login', [web, api]), undefined);
  assert.equal(repositoryForBranch('missing', [web, api]), undefined);

  const migrated = migrateNotesToRepositories(
    legacyDoc([note('login', 'feature/login'), note('shared', 'main'), note('loose', UNCLASSIFIED)]),
    [web, docs],
  );
  assert.equal(migrated.document.notes.find((item) => item.id === 'login')?.repository, web.id);
  assert.equal(migrated.document.notes.find((item) => item.id === 'shared')?.repository, undefined);
  assert.equal(migrated.document.notes.find((item) => item.id === 'loose')?.repository, undefined);
});

test('migration backs up notes.json and upgrades the stored schema', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const file = path.join(dir, 'notes.json');
    await writeFile(file, JSON.stringify(legacyDoc([note('keep', 'feature/login')]), null, 2), 'utf8');
    const store = testStore(file);
    await store.load();
    assert.equal(store.schemaVersion, 1);
    assert.equal(await store.migrateRepositories([web], file), true);
    assert.equal(store.schemaVersion, 2);
    assert.equal(store.get('keep')?.repository, web.id);
    const names = await readdir(dir);
    assert.equal(names.some((name) => name.startsWith('notes.json.backup-v1-')), true);
    const saved = JSON.parse(await readFile(file, 'utf8')) as { version: number; notes: Array<{ repository?: string }> };
    assert.equal(saved.version, 2);
    assert.equal(saved.notes[0]?.repository, web.id);
  } finally {
    await cleanup();
  }
});

function legacyDoc(notes: NoteDocument['notes']): NoteDocument {
  return { version: 1, notes };
}

function note(id: string, scope: string): NoteDocument['notes'][number] {
  return {
    id,
    text: `Note ${id}`,
    scope,
    priority: 'none',
    reminder: null,
    createdAt: '2026-12-18T17:04:00.000Z',
    updatedAt: '2026-12-18T17:04:00.000Z',
    completedAt: null,
    snoozedUntil: null,
  };
}
