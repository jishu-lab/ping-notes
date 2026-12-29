import { LEGACY_DOCUMENT_VERSION, UNCLASSIFIED } from '../constants';
import type { GitRepositoryInfo, Note, NoteDocument, NoteDraft } from '../types';
import { isUnclassifiedScope, isWholeRepositoryScope, normalizeRepository } from './scope';

export interface RepositoryMigrationResult {
  document: NoteDocument;
  changed: boolean;
}

/**
 * Assign repositories to branch-scoped notes once Git discovery has settled.
 * Unclassified notes stay unclassified. Ambiguous or unknown branches stay
 * branch-only and unassigned so two repositories never share notes by accident.
 */
export function migrateNotesToRepositories(
  document: NoteDocument,
  repositories: readonly GitRepositoryInfo[],
): RepositoryMigrationResult {
  if (document.version !== LEGACY_DOCUMENT_VERSION && document.notes.every((note) => note.repository || isUnclassifiedScope(note.scope) || isWholeRepositoryScope(note.scope))) {
    const next = { ...document, version: 2 as const };
    return { document: next, changed: document.version !== 2 };
  }

  const notes = document.notes.map((note) => assignNoteRepository(note, repositories));
  const draft = document.draft ? assignDraftRepository(document.draft, repositories) : document.draft;
  const changed =
    document.version !== 2 ||
    notes.some((note, index) => note.repository !== document.notes[index]?.repository) ||
    (draft?.repository ?? undefined) !== (document.draft?.repository ?? undefined);

  return {
    document: draft ? { version: 2, notes, draft } : { version: 2, notes },
    changed,
  };
}

export function assignNoteRepository(note: Note, repositories: readonly GitRepositoryInfo[]): Note {
  if (isUnclassifiedScope(note.scope)) {
    const { repository: _ignored, ...rest } = note;
    return rest;
  }
  if (normalizeRepository(note.repository)) {
    return note;
  }
  const repository = repositoryForBranch(note.scope, repositories);
  return repository ? { ...note, repository } : note;
}

function assignDraftRepository(draft: NoteDraft, repositories: readonly GitRepositoryInfo[]): NoteDraft {
  if (isUnclassifiedScope(draft.scope) || draft.scope === UNCLASSIFIED) {
    const { repository: _ignored, ...rest } = draft;
    return rest;
  }
  if (normalizeRepository(draft.repository)) {
    return draft;
  }
  const repository = repositoryForBranch(draft.scope, repositories);
  return repository ? { ...draft, repository } : draft;
}

export function repositoryForBranch(branch: string, repositories: readonly GitRepositoryInfo[]): string | undefined {
  if (!branch || isUnclassifiedScope(branch) || isWholeRepositoryScope(branch)) {
    return undefined;
  }
  if (repositories.length === 1) {
    return repositories[0]?.id;
  }
  const matches = repositories.filter((repo) => repo.branches.includes(branch) || repo.headName === branch);
  return matches.length === 1 ? matches[0]?.id : undefined;
}
