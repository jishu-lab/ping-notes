import { PRIORITY_RANK, UNCLASSIFIED, WHOLE_REPOSITORY } from '../../constants';
import type { GitRepositoryInfo, Note, ScopeFilter, SortMode } from '../../types';
import { formatRelativeTime, priorityLabel, scopeLabel } from '../../util/text';
import { firstPlainLine, noteHasImage } from '../../util/markdown';
import { reminderLabel } from '../../reminders/interval';
import { isOpen } from '../../reminders/schedule';
import { repositoryDisplayName, scopeKey, scopesMatch } from '../../git/scope';

export interface MoveTarget {
  id: string;
  label: string;
}

export interface NoteListItem {
  id: string;
  title: string;
  scope: string;
  repository?: string;
  tag?: string;
  priority: Note['priority'];
  priorityLabel: string | null;
  relativeTime: string;
  reminderLabel?: string;
  moveTargets: MoveTarget[];
  createdAt: string;
  hasImage: boolean;
  thumbnailId?: string;
}

export interface BranchGroup {
  scope: string;
  repository?: string;
  key: string;
  title: string;
  count: number;
  notes: NoteListItem[];
}

export interface RepoGroup {
  id: string;
  title: string;
  count: number;
  current: boolean;
  pinned: BranchGroup | null;
  whole: BranchGroup | null;
  branches: BranchGroup[];
}

export interface SidebarModel {
  currentBranch: string;
  currentRepository: string | null;
  repositoryCount: number;
  hasGitBranch: boolean;
  scopeFilter: ScopeFilter;
  tagFilter: string | null;
  sort: SortMode;
  counts: { all: number; branch: number; unclassified: number };
  tags: string[];
  pinned: BranchGroup | null;
  whole: BranchGroup | null;
  unclassified: BranchGroup | null;
  others: { total: number; branches: BranchGroup[] } | null;
  repositories: RepoGroup[] | null;
  unassigned: BranchGroup[] | null;
  completed: BranchGroup | null;
}

export function buildSidebar(
  notes: readonly Note[],
  options: {
    currentBranch: string;
    currentRepository?: string | null;
    repositories?: readonly GitRepositoryInfo[];
    scopeFilter: ScopeFilter;
    tagFilter: string | null;
    sort: SortMode;
    now: Date;
  },
): SidebarModel {
  const repositories = options.repositories ?? [];
  const currentRepository = options.currentRepository ?? repositories[0]?.id ?? null;
  const open = notes.filter(isOpen);
  const hasGitBranch = options.currentBranch !== UNCLASSIFIED;
  const matchCurrent = (note: Note) =>
    hasGitBranch &&
    scopesMatch(note, { scope: options.currentBranch, repository: currentRepository ?? undefined }, {
      repositoryCount: Math.max(repositories.length, 1),
    });
  const counts = {
    all: open.length,
    branch: hasGitBranch ? open.filter(matchCurrent).length : 0,
    unclassified: open.filter((note) => note.scope === UNCLASSIFIED).length,
  };
  const tags = uniqueTags(open);
  const tagFilter = options.tagFilter && tags.includes(options.tagFilter) ? options.tagFilter : null;
  const filtered = tagFilter ? open.filter((note) => note.tag === tagFilter) : open;
  const ctx = {
    currentBranch: options.currentBranch,
    currentRepository,
    repositories,
    sort: options.sort,
    now: options.now,
  };

  if (repositories.length > 1) {
    return buildMultiRepoSidebar(notes, filtered, options, counts, tags, tagFilter, ctx, hasGitBranch);
  }

  const pinned = pinnedGroup(filtered, { ...ctx, scopeFilter: options.scopeFilter }, hasGitBranch);
  const unclassifiedNotes = filtered.filter((note) => note.scope === UNCLASSIFIED);
  const showUnclassified =
    hasGitBranch &&
    (options.scopeFilter === 'unclassified' || (options.scopeFilter === 'all' && unclassifiedNotes.length > 0));
  const unclassified = showUnclassified ? makeGroup(UNCLASSIFIED, undefined, filtered, ctx) : null;
  const wholeNotes = filtered.filter((note) =>
    scopesMatch(note, { scope: WHOLE_REPOSITORY, repository: currentRepository ?? undefined }, { repositoryCount: 1 }),
  );
  const whole =
    options.scopeFilter === 'all' && wholeNotes.length > 0
      ? makeGroup(WHOLE_REPOSITORY, currentRepository ?? undefined, filtered, ctx)
      : null;

  const otherScopes = [...new Set(filtered.filter((note) => note.scope !== UNCLASSIFIED && note.scope !== WHOLE_REPOSITORY).map((note) => note.scope))]
    .filter((scope) => scope !== options.currentBranch)
    .sort((a, b) => a.localeCompare(b));
  const branches =
    options.scopeFilter === 'all'
      ? otherScopes.map((scope) => makeGroup(scope, currentRepository ?? undefined, filtered, ctx))
      : [];

  return {
    currentBranch: options.currentBranch,
    currentRepository,
    repositoryCount: repositories.length,
    hasGitBranch,
    scopeFilter: options.scopeFilter,
    tagFilter,
    sort: options.sort,
    counts,
    tags,
    pinned,
    whole,
    unclassified,
    others: branches.length
      ? { total: branches.reduce((sum, branch) => sum + branch.count, 0), branches }
      : null,
    repositories: null,
    unassigned: unassignedGroups(filtered, ctx, options.scopeFilter),
    completed: completedGroup(notes, ctx, options.scopeFilter, options.tagFilter),
  };
}

export function sortNotes(notes: readonly Note[], sort: SortMode): Note[] {
  return [...notes].sort((a, b) => compareNotes(a, b, sort));
}

function buildMultiRepoSidebar(
  notes: readonly Note[],
  filtered: readonly Note[],
  options: {
    currentBranch: string;
    scopeFilter: ScopeFilter;
    sort: SortMode;
    now: Date;
  },
  counts: SidebarModel['counts'],
  tags: string[],
  tagFilter: string | null,
  ctx: GroupContext,
  hasGitBranch: boolean,
): SidebarModel {
  const unclassifiedNotes = filtered.filter((note) => note.scope === UNCLASSIFIED);
  const showUnclassified =
    options.scopeFilter === 'unclassified' || (options.scopeFilter === 'all' && unclassifiedNotes.length > 0);
  const unclassified = showUnclassified ? makeGroup(UNCLASSIFIED, undefined, filtered, ctx) : null;

  const repoGroups: RepoGroup[] = [];
  if (options.scopeFilter !== 'unclassified') {
    const ordered = [...ctx.repositories].sort((a, b) => {
      if (a.id === ctx.currentRepository) {
        return -1;
      }
      if (b.id === ctx.currentRepository) {
        return 1;
      }
      return a.name.localeCompare(b.name);
    });
    for (const repo of ordered) {
      const current = repo.id === ctx.currentRepository;
      const branchName = current ? options.currentBranch : (repo.headName ?? UNCLASSIFIED);
      const repoNotes = filtered.filter((note) => note.repository === repo.id);
      if (options.scopeFilter === 'branch' && !current) {
        continue;
      }
      const pinned =
        branchName !== UNCLASSIFIED && (options.scopeFilter === 'all' || options.scopeFilter === 'branch')
          ? makeGroup(branchName, repo.id, repoNotes, ctx)
          : null;
      const whole =
        options.scopeFilter === 'all' ? makeGroup(WHOLE_REPOSITORY, repo.id, repoNotes, ctx) : null;
      const otherBranches =
        options.scopeFilter === 'all'
          ? [...new Set(repoNotes.map((note) => note.scope))]
              .filter((scope) => scope !== branchName && scope !== WHOLE_REPOSITORY && scope !== UNCLASSIFIED)
              .sort((a, b) => a.localeCompare(b))
              .map((scope) => makeGroup(scope, repo.id, repoNotes, ctx))
          : [];
      const count =
        (pinned?.count ?? 0) + (whole && whole.count > 0 ? whole.count : 0) + otherBranches.reduce((sum, group) => sum + group.count, 0);
      repoGroups.push({
        id: repo.id,
        title: repositoryDisplayName(repo, ctx.repositories),
        count,
        current,
        pinned: options.scopeFilter === 'branch' && !current ? null : pinned,
        whole: whole && whole.count > 0 ? whole : null,
        branches: otherBranches,
      });
    }
  }

  return {
    currentBranch: options.currentBranch,
    currentRepository: ctx.currentRepository,
    repositoryCount: ctx.repositories.length,
    hasGitBranch,
    scopeFilter: options.scopeFilter,
    tagFilter,
    sort: options.sort,
    counts,
    tags,
    pinned: repoGroups.find((group) => group.current)?.pinned ?? null,
    whole: repoGroups.find((group) => group.current)?.whole ?? null,
    unclassified,
    others: null,
    repositories: repoGroups,
    unassigned: unassignedGroups(filtered, ctx, options.scopeFilter),
    completed: completedGroup(notes, ctx, options.scopeFilter, tagFilter),
  };
}

interface GroupContext {
  currentBranch: string;
  currentRepository: string | null;
  repositories: readonly GitRepositoryInfo[];
  sort: SortMode;
  now: Date;
}

function pinnedGroup(
  notes: readonly Note[],
  options: GroupContext & { scopeFilter: ScopeFilter },
  hasGitBranch: boolean,
): BranchGroup | null {
  if (options.scopeFilter === 'unclassified') {
    return null;
  }
  if (!hasGitBranch) {
    if (options.scopeFilter === 'branch') {
      return { scope: UNCLASSIFIED, key: UNCLASSIFIED, title: 'Unclassified', count: 0, notes: [] };
    }
    return makeGroup(UNCLASSIFIED, undefined, notes, options);
  }
  return makeGroup(options.currentBranch, options.currentRepository ?? undefined, notes, options);
}

function makeGroup(
  scope: string,
  repository: string | undefined,
  notes: readonly Note[],
  options: GroupContext,
): BranchGroup {
  const matching = sortNotes(
    notes.filter((note) =>
      scopesMatch(note, { scope, repository }, { repositoryCount: Math.max(options.repositories.length, 1) }),
    ),
    options.sort,
  );
  return {
    scope,
    repository,
    key: scopeKey(scope, repository),
    title: scopeLabel(scope),
    count: matching.length,
    notes: matching.map((note) => toListItem(note, options)),
  };
}

function completedGroup(
  notes: readonly Note[],
  options: GroupContext,
  scopeFilter: ScopeFilter,
  tagFilter: string | null,
): BranchGroup | null {
  if (scopeFilter !== 'all') {
    return null;
  }
  const done = notes.filter((note) => note.completedAt !== null && (!tagFilter || note.tag === tagFilter));
  if (done.length === 0) {
    return null;
  }
  const matching = sortNotes(done, options.sort);
  return {
    scope: 'completed',
    key: 'completed',
    title: 'Completed',
    count: matching.length,
    notes: matching.map((note) => toListItem(note, options)),
  };
}

function unassignedGroups(
  notes: readonly Note[],
  options: GroupContext,
  scopeFilter: ScopeFilter,
): BranchGroup[] | null {
  if (scopeFilter !== 'all') {
    return null;
  }
  const leftover = notes.filter(
    (note) => note.scope !== UNCLASSIFIED && !note.repository && options.repositories.length > 1,
  );
  if (leftover.length === 0) {
    return null;
  }
  const scopes = [...new Set(leftover.map((note) => note.scope))].sort((a, b) => a.localeCompare(b));
  return scopes.map((scope) => makeGroup(scope, undefined, leftover, options));
}

function toListItem(note: Note, options: GroupContext): NoteListItem {
  const item: NoteListItem = {
    id: note.id,
    title: firstPlainLine(note.text, 180) || (noteHasImage(note.text) ? '[image]' : ''),
    scope: note.scope,
    priority: note.priority,
    priorityLabel: note.priority === 'none' ? null : priorityLabel(note.priority, true),
    relativeTime: formatRelativeTime(note.createdAt, options.now),
    moveTargets: moveTargets(note, options),
    createdAt: note.createdAt,
    hasImage: noteHasImage(note.text),
  };
  if (note.repository) {
    item.repository = note.repository;
  }
  const thumb = /attachment:([A-Za-z0-9._-]+)/.exec(note.text)?.[1];
  if (thumb) {
    item.thumbnailId = thumb;
  }
  if (note.tag) {
    item.tag = note.tag;
  }
  const label = reminderLabel(note.reminder, options.now);
  if (label) {
    item.reminderLabel = label;
  }
  return item;
}

function moveTargets(note: Note, options: GroupContext): MoveTarget[] {
  const targets: MoveTarget[] = [];
  if (note.scope !== UNCLASSIFIED) {
    targets.push({ id: UNCLASSIFIED, label: 'Unclassified' });
  }
  if (options.currentBranch !== UNCLASSIFIED) {
    const currentKey = scopeKey(options.currentBranch, options.currentRepository);
    const noteKey = scopeKey(note.scope, note.repository);
    if (noteKey !== currentKey) {
      targets.push({
        id: currentKey,
        label: options.repositories.length > 1 && options.currentRepository
          ? `${options.repositories.find((repo) => repo.id === options.currentRepository)?.name ?? 'repository'} / ${options.currentBranch}`
          : options.currentBranch,
      });
    }
  }
  return targets;
}

function compareNotes(a: Note, b: Note, sort: SortMode): number {
  if (sort === 'priority') {
    const rank = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (rank !== 0) {
      return rank;
    }
  }
  const created = Date.parse(b.createdAt) - Date.parse(a.createdAt);
  if (created !== 0) {
    return created;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function uniqueTags(notes: readonly Note[]): string[] {
  return [...new Set(notes.map((note) => note.tag).filter((tag): tag is string => Boolean(tag)))].sort((a, b) =>
    a.localeCompare(b),
  );
}
