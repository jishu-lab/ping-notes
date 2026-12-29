import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ATTACHMENT_CLEANUP_GRACE_MS, ATTACHMENT_MAX_BYTES } from '../constants';
import type { NoteDocument } from '../types';
import { nodeCode } from '../util/errors';
import { attachmentIdsInText } from '../util/markdown';

export interface SavedAttachment {
  id: string;
  fileName: string;
  mime: string;
  bytes: number;
}

const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

export function attachmentsDir(notesPath: string): string {
  return path.join(path.dirname(notesPath), 'attachments');
}

export function detectImageMime(buffer: Buffer, declared?: string): string | null {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buffer.length >= 6 && buffer.subarray(0, 3).toString('ascii') === 'GIF') {
    return 'image/gif';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (declared && MIME_EXT[declared]) {
    return null;
  }
  return null;
}

export async function saveAttachment(
  notesPath: string,
  buffer: Buffer,
  declaredMime?: string,
): Promise<SavedAttachment> {
  if (buffer.byteLength === 0) {
    throw new Error('That file is empty.');
  }
  if (buffer.byteLength > ATTACHMENT_MAX_BYTES) {
    throw new Error('Images must be 5 MB or smaller.');
  }
  const mime = detectImageMime(buffer, declaredMime);
  if (!mime) {
    throw new Error('Only image files can be attached.');
  }
  const dir = attachmentsDir(notesPath);
  await mkdir(dir, { recursive: true });
  const id = randomBytes(8).toString('hex');
  const fileName = `${id}.${MIME_EXT[mime]}`;
  await writeFile(path.join(dir, fileName), buffer);
  return { id, fileName, mime, bytes: buffer.byteLength };
}

export async function findAttachmentFile(notesPath: string, id: string): Promise<string | undefined> {
  if (!/^[A-Za-z0-9._-]+$/.test(id)) {
    return undefined;
  }
  const dir = attachmentsDir(notesPath);
  try {
    const names = await readdir(dir);
    const match = names.find((name) => name === id || name.startsWith(`${id}.`));
    return match ? path.join(dir, match) : undefined;
  } catch (error) {
    if (nodeCode(error) === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

export function referencedAttachmentIds(document: NoteDocument, extra: readonly string[] = []): Set<string> {
  const ids = new Set<string>(extra);
  for (const note of document.notes) {
    for (const id of attachmentIdsInText(note.text)) {
      ids.add(id);
    }
  }
  if (document.draft?.text) {
    for (const id of attachmentIdsInText(document.draft.text)) {
      ids.add(id);
    }
  }
  return ids;
}

export async function cleanupAttachments(
  notesPath: string,
  document: NoteDocument,
  options: { extraIds?: readonly string[]; now?: number; graceMs?: number } = {},
): Promise<string[]> {
  const dir = attachmentsDir(notesPath);
  let names: string[] = [];
  try {
    names = await readdir(dir);
  } catch (error) {
    if (nodeCode(error) === 'ENOENT') {
      return [];
    }
    throw error;
  }
  const keep = referencedAttachmentIds(document, options.extraIds ?? []);
  const now = options.now ?? Date.now();
  const grace = options.graceMs ?? ATTACHMENT_CLEANUP_GRACE_MS;
  const removed: string[] = [];
  for (const name of names) {
    const id = name.replace(/\.[^.]+$/, '');
    if (keep.has(id) || keep.has(name)) {
      continue;
    }
    const filePath = path.join(dir, name);
    try {
      const info = await stat(filePath);
      if (now - info.mtimeMs < grace) {
        continue;
      }
      await rm(filePath, { force: true });
      removed.push(id);
    } catch {
      // Leave a file in place if it cannot be inspected or removed.
    }
  }
  return removed;
}

export async function readAttachment(notesPath: string, id: string): Promise<{ filePath: string; mime: string } | undefined> {
  const filePath = await findAttachmentFile(notesPath, id);
  if (!filePath) {
    return undefined;
  }
  const buffer = await readFile(filePath);
  const mime = detectImageMime(buffer) ?? 'application/octet-stream';
  return { filePath, mime };
}
