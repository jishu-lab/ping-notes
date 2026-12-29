import { UNCLASSIFIED, WHOLE_REPOSITORY } from '../constants';
import type { GitRepositoryInfo, Note } from '../types';

export interface NoteScope {
  scope: string;
  repository?: string;
}

export function normalizeRepository(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function isUnclassifiedScope(scope: string): boolean {
  return scope === UNCLASSIFIED;
}

export function isWholeRepositoryScope(scope: string): boolean {
  return scope === WHOLE_REPOSITORY;
}

export function noteRepository(note: Pick<Note, 'scope' | 'repository'>): string | undefined {
  if (isUnclassifiedScope(note.scope)) {
    return undefined;
  }
  return normalizeRepository(note.repository);
}

export function scopesMatch(
  note: Pick<Note, 'scope' | 'repository'>,
  target: NoteScope,
  options: { repositoryCount?: number } = {},
): boolean {
  if (note.scope !== target.scope) {
    return false;
  }
  if (isUnclassifiedScope(target.scope)) {
    return true;
  }
  const noteRepo = noteRepository(note);
  const targetRepo = normalizeRepository(target.repository);
  if (noteRepo && targetRepo) {
    return noteRepo === targetRepo;
  }
  if (!noteRepo && !targetRepo) {
    return true;
  }
  // Unassigned legacy notes stay visible on the matching branch only when a
  // single repository is in play, so two repos never share same-named branches.
  if (!noteRepo && targetRepo && (options.repositoryCount ?? 1) <= 1) {
    return true;
  }
  return false;
}

export function scopeKey(scope: string, repository?: string | null): string {
  if (isUnclassifiedScope(scope)) {
    return UNCLASSIFIED;
  }
  const repo = normalizeRepository(repository);
  return repo ? `${repo}\0${scope}` : scope;
}

export function parseScopeKey(key: string): NoteScope {
  const split = key.indexOf('\0');
  if (split < 0) {
    return { scope: key };
  }
  return { repository: key.slice(0, split), scope: key.slice(split + 1) };
}

export function repositoryDisplayName(
  repo: Pick<GitRepositoryInfo, 'id' | 'name' | 'path'>,
  repositories: readonly Pick<GitRepositoryInfo, 'name'>[],
): string {
  const collisions = repositories.filter((item) => item.name === repo.name).length;
  return collisions > 1 ? `${repo.name} (${repo.path})` : repo.name;
}

export function scopeDisplayLabel(
  scope: string,
  repository: string | undefined,
  repositories: readonly GitRepositoryInfo[],
): string {
  if (isUnclassifiedScope(scope)) {
    return 'Unclassified';
  }
  const repo = repositories.find((item) => item.id === repository);
  const repoName = repo ? repositoryDisplayName(repo, repositories) : repository;
  if (isWholeRepositoryScope(scope)) {
    return repoName ? `Whole repository (${repoName})` : 'Whole repository';
  }
  if (repositories.length > 1 && repoName) {
    return `${repoName} / ${scope}`;
  }
  return scope;
}

export function defaultScopeForRepository(repo: GitRepositoryInfo | undefined): NoteScope {
  if (!repo || !repo.headName) {
    return { scope: UNCLASSIFIED };
  }
  return { scope: repo.headName, repository: repo.id };
}
