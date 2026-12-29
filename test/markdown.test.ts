import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstPlainLine, stripMarkdown } from '../src/util/markdown';
import { bundleNotes } from '../src/reminders/bundle';
import type { Note } from '../src/types';

test('markdown stripping keeps ordinary characters and drops decorations', () => {
  assert.equal(stripMarkdown('# Release checklist'), 'Release checklist');
  assert.equal(stripMarkdown('Ask **Maya** about the _retry_ timeout'), 'Ask Maya about the retry timeout');
  assert.equal(stripMarkdown('Keep snake_case and C#'), 'Keep snake_case and C#');
  assert.equal(stripMarkdown('See [docs](https://example.com/login)'), 'See docs');
  assert.equal(stripMarkdown('`npm test` and ~~old~~'), 'npm test and old');
  assert.equal(stripMarkdown('> quoted thought'), 'quoted thought');
  assert.equal(stripMarkdown('- [ ] Re-run `npm test`'), 'Re-run npm test');
  assert.equal(stripMarkdown('1. Update the changelog'), 'Update the changelog');
});

test('image-only first lines fall through to the next text line', () => {
  assert.equal(firstPlainLine('![Screenshot of the broken redirect](attachment:abc123)\nLogin form loses focus'), 'Login form loses focus');
  assert.equal(firstPlainLine('![](attachment:abc123)\nLogin form loses focus'), 'Login form loses focus');
  assert.equal(firstPlainLine('![](attachment:abc123)\n\nLogin form loses focus'), 'Login form loses focus');
  assert.equal(stripMarkdown('![](attachment:abc123)'), '[image]');
});

test('reminder toasts quote stripped note text', () => {
  const note: Note = {
    id: 'md-1',
    text: '# Release checklist\nAsk **Maya**',
    scope: 'feature/login',
    priority: 'medium',
    reminder: null,
    createdAt: '2026-12-18T17:04:00.000Z',
    updatedAt: '2026-12-18T17:04:00.000Z',
    completedAt: null,
    snoozedUntil: null,
  };
  const toast = bundleNotes([note], { trigger: 'schedule', showNoteText: true });
  assert.match(toast.lines[0] ?? '', /Release checklist/);
  assert.equal((toast.lines[0] ?? '').includes('#'), false);
  assert.equal((toast.lines[0] ?? '').includes('**'), false);
});
