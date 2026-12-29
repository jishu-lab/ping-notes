import { INTERVALS, UNCLASSIFIED, WHOLE_REPOSITORY, type IntervalSpec } from '../../constants';
import type { GitRepositoryInfo, GitWorkspaceState, IntervalId, Note, NoteDraft } from '../../types';
import {
  customMinutesOf,
  customMinutesOrDefault,
  defaultPickedDateTime,
  intervalIdOf,
  localDateValue,
  normalizeRemindDate,
  normalizeRemindTime,
  pickedDateTimeFromReminder,
} from '../../reminders/interval';
import { isOpen } from '../../reminders/schedule';
import { defaultScopeForRepository, repositoryDisplayName, scopesMatch } from '../../git/scope';
import type { QuickNoteState } from '../messages';

export interface BranchPickerOption {
  id: string;
  label: string;
  current?: boolean;
  deleted?: boolean;
  count?: number;
  kind: 'branch' | 'whole' | 'unclassified';
}

export function buildQuickNoteState(input: {
  revision: number;
  note: Note | null;
  draft: NoteDraft | null;
  currentBranch: string;
  git?: GitWorkspaceState;
  notes: readonly Note[];
  defaultInterval: IntervalId;
  defaultCustomMinutes: number;
  returnFile: string | null;
  isMac: boolean;
  now?: Date;
  attachmentUris?: Record<string, string>;
  cspNonce?: string;
}): QuickNoteState {
  const now = input.now ?? new Date();
  const git = input.git ?? emptyGit(input.currentBranch);
  const fallbackMinutes = customMinutesOrDefault(input.defaultCustomMinutes);
  const fallbackPicked = defaultPickedDateTime(now);
  const activeRepo = git.repositories.find((repo) => repo.id === git.activeRepositoryId) ?? git.repositories[0];
  const defaults = defaultScopeForRepository(git.repositories.length === 0 ? undefined : activeRepo);
  const source = input.note
    ? {
        text: input.note.text,
        scope: input.note.scope,
        repository: input.note.repository ?? (input.note.scope === UNCLASSIFIED ? null : defaults.repository ?? null),
        priority: input.note.priority,
        tag: input.note.tag ?? null,
        remind: input.note.reminder !== null,
        interval: input.note.reminder ? intervalIdOf(input.note.reminder, now) : input.defaultInterval,
        customMinutes: input.note.reminder
          ? customMinutesOf(input.note.reminder, fallbackMinutes)
          : fallbackMinutes,
        ...pickedDateTimeFromReminder(input.note.reminder, now),
      }
    : input.draft
      ? {
          text: input.draft.text,
          scope: input.draft.scope,
          repository: input.draft.repository ?? (input.draft.scope === UNCLASSIFIED ? null : defaults.repository ?? null),
          priority: input.draft.priority,
          tag: input.draft.tag ?? null,
          remind: input.draft.remind,
          interval: input.draft.interval,
          customMinutes: customMinutesOrDefault(input.draft.customMinutes, fallbackMinutes),
          remindDate: normalizeRemindDate(input.draft.remindDate) ?? fallbackPicked.remindDate,
          remindTime: normalizeRemindTime(input.draft.remindTime) ?? fallbackPicked.remindTime,
        }
      : {
          text: '',
          scope: defaults.scope === UNCLASSIFIED ? (git.repositories.length === 0 ? input.currentBranch : UNCLASSIFIED) : defaults.scope,
          repository: defaults.repository ?? null,
          priority: 'none' as const,
          tag: null,
          remind: true,
          interval: input.defaultInterval,
          customMinutes: fallbackMinutes,
          ...fallbackPicked,
        };

  const repository = source.scope === UNCLASSIFIED ? null : source.repository;
  const selectedRepo = git.repositories.find((repo) => repo.id === repository) ?? activeRepo;

  return {
    revision: input.revision,
    editing: input.note !== null,
    editingId: input.note?.id ?? null,
    completed: input.note !== null && input.note.completedAt !== null,
    text: source.text,
    scope: source.scope,
    repository,
    repositories: git.repositories.map((repo) => ({
      id: repo.id,
      label: repositoryDisplayName(repo, git.repositories),
      path: repo.path,
    })),
    showRepositoryPicker: git.repositories.length > 1,
    branches: branchOptions(selectedRepo, git, input.notes, source.scope, repository),
    repoBranches: Object.fromEntries(
      git.repositories.map((repo) => [repo.id, branchOptions(repo, git, input.notes, source.scope, repo.id)]),
    ),
    repoHeads: Object.fromEntries(git.repositories.map((repo) => [repo.id, repo.headName ?? UNCLASSIFIED])),
    priority: source.priority,
    tag: source.tag,
    remind: source.remind,
    interval: resolveVisibleInterval(source.interval, source.remind, input.defaultInterval),
    preferredInterval: source.interval,
    customMinutes: source.customMinutes,
    remindDate: source.remindDate,
    remindTime: source.remindTime,
    todayDate: localDateValue(now),
    scopes: branchOptions(selectedRepo, git, input.notes, source.scope, repository).map((item) => ({
      id: item.id,
      label: item.label,
    })),
    tags: tagOptions(input.notes, source.tag),
    returnFile: input.returnFile,
    saveHint: input.isMac ? 'Cmd+Enter' : 'Ctrl+Enter',
    attachmentUris: input.attachmentUris ?? {},
    cspNonce: input.cspNonce ?? '',
    helper:
      git.repositories.length > 1
        ? 'Defaults to the repository and branch you’re on · pick “Whole repository” or “Unclassified” if it isn’t tied to one branch.'
        : 'Scope defaults to your current branch · pick "Unclassified" if it\'s not tied to one.',
  };
}

export function branchOptions(
  repo: GitRepositoryInfo | undefined,
  git: GitWorkspaceState,
  notes: readonly Note[],
  selected: string,
  repository: string | null,
): BranchPickerOption[] {
  const options: BranchPickerOption[] = [];
  const seen = new Set<string>();
  const add = (option: BranchPickerOption) => {
    if (seen.has(option.id)) {
      return;
    }
    seen.add(option.id);
    options.push(option);
  };

  if (repo?.headName) {
    add({
      id: repo.headName,
      label: repo.headName,
      current: true,
      kind: 'branch',
      count: noteCount(notes, repo.headName, repo.id, git.repositories.length),
    });
  } else if (!repo && git.activeBranch && git.activeBranch !== UNCLASSIFIED) {
    add({
      id: git.activeBranch,
      label: git.activeBranch,
      current: true,
      kind: 'branch',
    });
  }
  for (const branch of repo?.branches ?? []) {
    if (branch === repo?.headName) {
      continue;
    }
    add({
      id: branch,
      label: branch,
      kind: 'branch',
      count: noteCount(notes, branch, repo?.id ?? null, git.repositories.length),
    });
  }
  if (repo) {
    add({ id: WHOLE_REPOSITORY, label: `Whole repository (${repo.name})`, kind: 'whole' });
  }
  add({ id: UNCLASSIFIED, label: 'Unclassified', kind: 'unclassified' });

  const local = new Set(repo?.branches ?? []);
  if (repo?.headName) {
    local.add(repo.headName);
  } else if (!repo && git.activeBranch && git.activeBranch !== UNCLASSIFIED) {
    local.add(git.activeBranch);
  }
  if (selected && !seen.has(selected) && selected !== UNCLASSIFIED) {
    add({
      id: selected,
      label: selected,
      deleted: Boolean(repo) && selected !== WHOLE_REPOSITORY && !local.has(selected),
      kind: selected === WHOLE_REPOSITORY ? 'whole' : 'branch',
    });
  }
  const leftover = [...new Set(notes
    .filter((note) => isOpen(note) && note.scope !== UNCLASSIFIED && note.scope !== WHOLE_REPOSITORY)
    .filter((note) => !(repository && note.repository && note.repository !== repository))
    .map((note) => note.scope)
    .filter((scope) => !local.has(scope) && scope !== selected))].sort((a, b) => a.localeCompare(b));
  for (const scope of leftover) {
    add({ id: scope, label: scope, deleted: Boolean(repo), kind: 'branch' });
  }
  return options;
}

export interface ReminderToggleState {
  remind: boolean;
  visibleInterval: IntervalId;
  preferredInterval: IntervalId;
  lastNonDateInterval: IntervalId;
  remindDate: string;
  remindTime: string;
}

export function createReminderToggleState(input: {
  remind: boolean;
  interval: IntervalId;
  preferredInterval?: IntervalId;
  fallbackInterval?: IntervalId;
  remindDate: string;
  remindTime: string;
}): ReminderToggleState {
  const preferredInterval = input.preferredInterval ?? input.interval;
  const fallback =
    input.fallbackInterval && input.fallbackInterval !== 'date'
      ? input.fallbackInterval
      : input.interval !== 'date'
        ? input.interval
        : '30min';
  return {
    remind: input.remind,
    visibleInterval: resolveVisibleInterval(preferredInterval, input.remind, fallback),
    preferredInterval,
    lastNonDateInterval: fallback,
    remindDate: input.remindDate,
    remindTime: input.remindTime,
  };
}

export function toggleRemindControl(current: ReminderToggleState, remind: boolean): ReminderToggleState {
  return {
    ...current,
    remind,
    visibleInterval: resolveVisibleInterval(current.preferredInterval, remind, current.lastNonDateInterval),
  };
}

export function selectIntervalControl(current: ReminderToggleState, interval: IntervalId): ReminderToggleState {
  const lastNonDateInterval = interval !== 'date' ? interval : current.lastNonDateInterval;
  return {
    ...current,
    preferredInterval: interval,
    lastNonDateInterval,
    visibleInterval: resolveVisibleInterval(interval, current.remind, lastNonDateInterval),
  };
}

export function intervalOptionsForRemind(remind: boolean): readonly IntervalSpec[] {
  return remind ? INTERVALS : INTERVALS.filter((item) => item.id !== 'date');
}

export function resolveVisibleInterval(
  interval: IntervalId,
  remind: boolean,
  fallback: IntervalId = '30min',
): IntervalId {
  if (remind || interval !== 'date') {
    return interval;
  }
  return fallback !== 'date' ? fallback : '30min';
}

export function quickNoteCompletionControl(
  state: Pick<QuickNoteState, 'editing' | 'completed'>,
): 'markDone' | 'reopen' | null {
  if (!state.editing) {
    return null;
  }
  return state.completed ? 'reopen' : 'markDone';
}

function noteCount(notes: readonly Note[], scope: string, repository: string | null, repositoryCount: number): number {
  return notes.filter(
    (note) =>
      isOpen(note) &&
      scopesMatch(note, { scope, repository: repository ?? undefined }, { repositoryCount }),
  ).length;
}

function tagOptions(notes: readonly Note[], selected: string | null): string[] {
  const tags = new Set<string>();
  for (const note of notes) {
    if (note.tag) {
      tags.add(note.tag);
    }
  }
  if (selected) {
    tags.add(selected);
  }
  return [...tags].sort((a, b) => a.localeCompare(b));
}

function emptyGit(currentBranch: string): GitWorkspaceState {
  return {
    repositories: [],
    activeRepositoryId: null,
    activeBranch: currentBranch,
    discovered: true,
  };
}
