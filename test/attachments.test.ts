import assert from 'node:assert/strict';
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { attachmentsDir, cleanupAttachments, detectImageMime, saveAttachment } from '../src/store/attachments';
import { imageMarkdown } from '../src/util/markdown';
import { validateNoteInput } from '../src/util/validation';
import { tempDir, testStore } from './helpers';

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

test('attachments are stored beside notes.json and image-only notes can be saved', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const notesPath = path.join(dir, 'notes.json');
    const saved = await saveAttachment(notesPath, PNG, 'image/png');
    assert.equal(detectImageMime(PNG), 'image/png');
    const files = await readdir(attachmentsDir(notesPath));
    assert.equal(files.includes(saved.fileName), true);

    const store = testStore(notesPath, { newId: () => 'img-1' });
    await store.load();
    const text = imageMarkdown(saved.id, 'Screenshot');
    assert.equal(validateNoteInput({
      text,
      scope: 'main',
      priority: 'none',
      remind: false,
      interval: '30min',
    }), null);
    const note = await store.create({
      text,
      scope: 'main',
      priority: 'none',
      remind: false,
      interval: '30min',
    });
    assert.equal(note.text.includes(`attachment:${saved.id}`), true);
  } finally {
    await cleanup();
  }
});

test('non-image files are rejected and unused attachments are cleaned up after the grace period', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const notesPath = path.join(dir, 'notes.json');
    await assert.rejects(() => saveAttachment(notesPath, Buffer.from('not-an-image'), 'text/plain'), /Only image files/);
    const saved = await saveAttachment(notesPath, PNG, 'image/png');
    const store = testStore(notesPath);
    await store.load();
    await store.create({
      text: imageMarkdown(saved.id),
      scope: 'main',
      priority: 'none',
      remind: false,
      interval: '30min',
    });
    assert.deepEqual(await cleanupAttachments(notesPath, store.snapshot(), { graceMs: 0 }), []);

    await store.remove(store.notes()[0]!.id);
    const kept = await cleanupAttachments(notesPath, store.snapshot(), { graceMs: 60_000 });
    assert.deepEqual(kept, []);
    const removed = await cleanupAttachments(notesPath, store.snapshot(), { graceMs: 0, now: Date.now() + 1 });
    assert.equal(removed.includes(saved.id), true);
  } finally {
    await cleanup();
  }
});

test('drafts keep their attachments until the draft is cleared', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const notesPath = path.join(dir, 'notes.json');
    const saved = await saveAttachment(notesPath, PNG, 'image/png');
    const store = testStore(notesPath);
    await store.load();
    await store.setDraft({
      text: imageMarkdown(saved.id, 'Draft shot'),
      scope: 'main',
      priority: 'none',
      remind: false,
      interval: '30min',
      updatedAt: '2026-12-20T09:00:00.000Z',
    });
    assert.deepEqual(await cleanupAttachments(notesPath, store.snapshot(), { graceMs: 0, now: Date.now() + 1 }), []);
    await writeFile(path.join(attachmentsDir(notesPath), 'orphan.png'), PNG);
    const removed = await cleanupAttachments(notesPath, store.snapshot(), { graceMs: 0, now: Date.now() + 1 });
    assert.equal(removed.includes('orphan'), true);
  } finally {
    await cleanup();
  }
});
