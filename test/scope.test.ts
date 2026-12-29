import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UNCLASSIFIED, WHOLE_REPOSITORY } from '../src/constants';
import { scopesMatch, scopeDisplayLabel, scopeKey } from '../src/git/scope';
import { openNotesForScope } from '../src/reminders/schedule';
import type { GitRepositoryInfo, Note } from '../src/types';
import { buildSidebar } from '../src/views/sidebar/grouping';
import { branchOptions } from '../src/views/quick-note/state';

const web: GitRepositoryInfo = {
  id: 'file:///workspace/web-app',
  name: 'web-app',
  path: '/workspace/web-app',
  headName: 'feature/login',
  branches: ['feature/login', 'feature/payments', 'main'],
};
const api: GitRepositoryInfo = {
  id: 'file:///workspace/api-service',
  name: 'api-service',
  path: '/workspace/api-service',
  headName: 'main',
  branches: ['main'],
};

test('same-named branches in different repositories do not share notes', () => {
  const webNote = sample({ id: 'web', scope: 'main', repository: web.id });
  const apiNote = sample({ id: 'api', scope: 'main', repository: api.id });
  assert.equal(scopesMatch(webNote, { scope: 'main', repository: web.id }, { repositoryCount: 2 }), true);
  assert.equal(scopesMatch(apiNote, { scope: 'main', repository: web.id }, { repositoryCount: 2 }), false);
  assert.deepEqual(
    openNotesForScope([webNote, apiNote], scopeKey('main', web.id)).map((note) => note.id),
    ['web'],
  );
});

test('This Branch and multi-repo grouping respect repository plus branch', () => {
  const notes = [
    sample({ id: 'login', text: 'Login form loses focus', scope: 'feature/login', repository: web.id }),
    sample({ id: 'whole', text: 'Repo wide', scope: WHOLE_REPOSITORY, repository: web.id }),
    sample({ id: 'pay', text: 'Payments copy', scope: 'feature/payments', repository: web.id }),
    sample({ id: 'api', text: 'API timeout', scope: 'main', repository: api.id }),
    sample({ id: 'loose', text: 'Book dentist', scope: UNCLASSIFIED }),
  ];
  const model = buildSidebar(notes, {
    currentBranch: 'feature/login',
    currentRepository: web.id,
    repositories: [web, api],
    scopeFilter: 'all',
    tagFilter: null,
    sort: 'priority',
    now: new Date('2026-12-18T18:00:00.000Z'),
  });
  assert.equal(model.counts.branch, 1);
  assert.equal(model.repositories?.[0]?.id, web.id);
  assert.equal(model.repositories?.[0]?.pinned?.notes[0]?.id, 'login');
  assert.equal(model.repositories?.[0]?.whole?.notes[0]?.id, 'whole');
  assert.equal(model.repositories?.[1]?.id, api.id);
  assert.equal(model.unclassified?.notes[0]?.id, 'loose');

  const branchOnly = buildSidebar(notes, {
    currentBranch: 'feature/login',
    currentRepository: web.id,
    repositories: [web, api],
    scopeFilter: 'branch',
    tagFilter: null,
    sort: 'priority',
    now: new Date('2026-12-18T18:00:00.000Z'),
  });
  assert.deepEqual(branchOnly.pinned?.notes.map((note) => note.id), ['login']);
});

test('the branch picker lists local branches, whole repository, unclassified, and deleted branches', () => {
  const options = branchOptions(
    web,
    { repositories: [web, api], activeRepositoryId: web.id, activeBranch: 'feature/login', discovered: true },
    [sample({ id: 'gone', scope: 'feature/old', repository: web.id })],
    'feature/login',
    web.id,
  );
  assert.equal(options[0]?.id, 'feature/login');
  assert.equal(options[0]?.current, true);
  assert.equal(options.some((item) => item.id === 'feature/payments'), true);
  assert.equal(options.some((item) => item.id === WHOLE_REPOSITORY), true);
  assert.equal(options.some((item) => item.id === UNCLASSIFIED), true);
  assert.equal(options.some((item) => item.id === 'feature/old' && item.deleted), true);
});

test('completed notes stay reachable in a collapsed sidebar section', () => {
  const model = buildSidebar(
    [
      sample({ id: 'open', text: 'Still open', completedAt: null }),
      sample({ id: 'done', text: 'Already finished', completedAt: '2026-12-18T18:00:00.000Z' }),
    ],
    {
      currentBranch: 'feature/login',
      currentRepository: web.id,
      repositories: [web, api],
      scopeFilter: 'all',
      tagFilter: null,
      sort: 'priority',
      now: new Date('2026-12-18T18:00:00.000Z'),
    },
  );
  assert.equal(model.completed?.count, 1);
  assert.equal(model.completed?.notes[0]?.id, 'done');
  assert.equal(model.pinned?.notes.some((note) => note.id === 'done'), false);
});

test('toast scope labels include the repository when several are open', () => {
  assert.equal(scopeDisplayLabel('feature/login', web.id, [web, api]), 'web-app / feature/login');
  assert.equal(scopeDisplayLabel('feature/login', web.id, [web]), 'feature/login');
});

function sample(overrides: Partial<Note>): Note {
  return {
    id: 'note-1',
    text: 'Check Stripe webhook retry timeout on 504s',
    scope: 'feature/login',
    priority: 'none',
    reminder: null,
    createdAt: '2026-12-18T17:04:00.000Z',
    updatedAt: '2026-12-18T17:04:00.000Z',
    completedAt: null,
    snoozedUntil: null,
    ...overrides,
  };
}
