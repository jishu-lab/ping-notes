import { DOCUMENT_VERSION, LEGACY_DOCUMENT_VERSION, isIntervalId } from '../constants';
import type { IntervalId, Note, NoteDocument, NoteDraft, NoteReminder, Priority } from '../types';
import { normalizePriority, normalizeScope, normalizeTag, normalizeText } from '../util/text';
import { noteHasImage } from '../util/markdown';
import { normalizeCustomMinutes, normalizeRemindDate, normalizeRemindTime } from '../reminders/interval';
import { isUnclassifiedScope, normalizeRepository } from '../git/scope';

export function emptyDocument(): NoteDocument {
  return { version: DOCUMENT_VERSION, notes: [] };
}

export interface DocumentMigrationResult {
  document: NoteDocument;
  warning?: string;
  unsupportedVersion?: number;
}

/**
 * Dispatch schema migrations before normalizing fields.
 * Unknown future versions are normalized for read-only display and flagged so writes are blocked.
 */
export function migrateDocument(raw: unknown): DocumentMigrationResult {
  if (!raw || typeof raw !== 'object') {
    return { document: emptyDocument() };
  }
  const source = raw as { version?: unknown };
  const version = source.version;
  if (typeof version === 'number' && Number.isFinite(version) && version > DOCUMENT_VERSION) {
    return {
      document: normalizeDocument(raw),
      warning: `PingNotes opened notes.json saved by a newer schema version (${version}). Notes are read-only so newer data is not overwritten; update PingNotes to save changes.`,
      unsupportedVersion: version,
    };
  }
  const normalizedVersion =
    typeof version === 'number' && version === DOCUMENT_VERSION ? DOCUMENT_VERSION : LEGACY_DOCUMENT_VERSION;
  return { document: normalizeDocument(raw, normalizedVersion) };
}

export function normalizeDocument(raw: unknown, version: 1 | 2 = DOCUMENT_VERSION): NoteDocument {
  if (!raw || typeof raw !== 'object') {
    return emptyDocument();
  }
  const source = raw as Partial<NoteDocument>;
  const notes = Array.isArray(source.notes)
    ? source.notes.map((note) => normalizeNote(note)).filter((note): note is Note => note !== null)
    : [];
  const draft = normalizeDraft(source.draft);
  return draft ? { version, notes, draft } : { version, notes };
}

function normalizeNote(raw: unknown): Note | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const source = raw as Partial<Note>;
  if (typeof source.id !== 'string' || !source.id) {
    return null;
  }
  const rawText = typeof source.text === 'string' ? source.text.replace(/\r\n/g, '\n') : '';
  const text = normalizeText(rawText) ?? (noteHasImage(rawText) ? rawText.trim() : null);
  if (!text) {
    return null;
  }
  const createdAt = typeof source.createdAt === 'string' ? source.createdAt : new Date(0).toISOString();
  const updatedAt = typeof source.updatedAt === 'string' ? source.updatedAt : createdAt;
  const scope = normalizeScope(typeof source.scope === 'string' ? source.scope : undefined);
  const note: Note = {
    id: source.id,
    text,
    scope,
    priority: normalizePriority(source.priority),
    tag: normalizeTag(typeof source.tag === 'string' ? source.tag : undefined),
    reminder: normalizeReminder(source.reminder),
    createdAt,
    updatedAt,
    completedAt: typeof source.completedAt === 'string' ? source.completedAt : null,
    snoozedUntil: typeof source.snoozedUntil === 'string' ? source.snoozedUntil : null,
  };
  const repository = normalizeRepository(typeof source.repository === 'string' ? source.repository : undefined);
  if (repository && !isUnclassifiedScope(scope)) {
    note.repository = repository;
  }
  return note;
}

function normalizeReminder(raw: unknown): NoteReminder | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const source = raw as Partial<NoteReminder>;
  if (typeof source.nextAt !== 'string' || !Number.isFinite(Date.parse(source.nextAt))) {
    return null;
  }
  if (source.kind === 'once') {
    return { kind: 'once', nextAt: source.nextAt };
  }
  if (source.kind === 'every') {
    const minutes = typeof source.everyMinutes === 'number' && source.everyMinutes > 0 ? source.everyMinutes : 30;
    return { kind: 'every', everyMinutes: minutes, nextAt: source.nextAt };
  }
  return null;
}

function normalizeDraft(raw: unknown): NoteDraft | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const source = raw as Partial<NoteDraft>;
  if (typeof source.text !== 'string') {
    return null;
  }
  const text = source.text.replace(/\r\n/g, '\n');
  if (!text.trim() && !noteHasImage(text)) {
    return null;
  }
  const interval: IntervalId = isIntervalId(source.interval) ? source.interval : '30min';
  const priority: Priority = normalizePriority(source.priority);
  const scope = normalizeScope(typeof source.scope === 'string' ? source.scope : undefined);
  const draft: NoteDraft = {
    text,
    scope,
    priority,
    tag: normalizeTag(typeof source.tag === 'string' ? source.tag : undefined),
    remind: source.remind === true,
    interval,
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : new Date(0).toISOString(),
  };
  const repository = normalizeRepository(typeof source.repository === 'string' ? source.repository : undefined);
  if (repository && !isUnclassifiedScope(scope)) {
    draft.repository = repository;
  }
  const customMinutes = normalizeCustomMinutes(source.customMinutes);
  if (customMinutes) {
    draft.customMinutes = customMinutes;
  }
  const remindDate = normalizeRemindDate(source.remindDate);
  const remindTime = normalizeRemindTime(source.remindTime);
  if (remindDate) {
    draft.remindDate = remindDate;
  }
  if (remindTime) {
    draft.remindTime = remindTime;
  }
  return draft;
}
