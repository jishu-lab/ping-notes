import { PRIORITIES, PRIORITY_LABEL, UNCLASSIFIED } from '../../constants';
import type { IntervalId, Priority } from '../../types';
import { validateNoteInput } from '../../util/validation';
import { attachmentIdsInText } from '../../util/markdown';
import { openableExternalUrl } from '../../util/links';
import { ICON, svgIcon } from '../dom';
import {
  parseHostToQuickNote,
  type DraftPayload,
  type QuickNotePersistedState,
  type QuickNoteState,
  type QuickNoteToHost,
} from '../messages';
import { vscodeApi } from '../vscode-api';
import { createLiveEditor, type LiveEditor } from './editor';
import { createSearchPicker, type SearchPicker } from './picker';
import {
  createReminderToggleState,
  intervalOptionsForRemind,
  selectIntervalControl,
  toggleRemindControl,
} from './state';

const ADD_TAG = '__add__';
const MAX_WIDTH = 1600;
const MAX_BYTES = 5 * 1024 * 1024;

function boot(): void {
  const vscode = vscodeApi();
  const editorHost = required<HTMLElement>('editor');
  const priority = required<HTMLSelectElement>('priority');
  const tag = required<HTMLSelectElement>('tag');
  const tagInput = required<HTMLInputElement>('tag-input');
  const tagWrap = required<HTMLElement>('tag-wrap');
  const remind = required<HTMLInputElement>('remind');
  const interval = required<HTMLSelectElement>('interval');
  const customWrap = required<HTMLElement>('custom-interval');
  const customMinutes = required<HTMLInputElement>('custom-minutes');
  const dateWrap = required<HTMLElement>('date-interval');
  const remindDate = required<HTMLInputElement>('remind-date');
  const remindTime = required<HTMLInputElement>('remind-time');
  const validation = required<HTMLElement>('validation');
  const returnLine = required<HTMLElement>('return-line');
  const saveHint = required<HTMLElement>('save-hint');
  const priorityDot = required<HTMLElement>('priority-dot');
  const scopeWrap = required<HTMLElement>('scope-wrap');
  const repositoryField = required<HTMLElement>('repository-field');
  const repositoryWrap = required<HTMLElement>('repository-wrap');
  const markDoneButton = required<HTMLButtonElement>('mark-done');
  const reopenButton = required<HTMLButtonElement>('reopen');
  const attachButton = required<HTMLButtonElement>('attach-image');

  let state = readState();
  let reminderState = createReminderToggleState({
    remind: state.remind,
    interval: state.interval,
    preferredInterval: state.preferredInterval,
    remindDate: state.remindDate,
    remindTime: state.remindTime,
  });
  let addingTag = false;
  let draftTimer = 0;
  let pendingImage: ((value: { id: string; uri: string }) => void) | undefined;

  const post = (message: QuickNoteToHost) => vscode.postMessage(message);

  const editor: LiveEditor = createLiveEditor({
    parent: editorHost,
    nonce: state.cspNonce,
    placeholder: "What's on your mind?",
    initialText: state.text,
    attachmentUris: state.attachmentUris,
    onChange: () => {
      showValidation('');
      scheduleDraft();
      post({ type: 'holdAttachments', ids: attachmentIdsInText(editor.getText()) });
    },
    onAttachRequest: () => post({ type: 'pickImage' }),
    onPasteImage: (file) => {
      void attachFile(file);
    },
    onDropImage: (file) => {
      void attachFile(file);
    },
    onDropUris: (uris) => {
      post({ type: 'dropUris', uris });
    },
    onOpenLink: (href) => {
      if (openableExternalUrl(href)) {
        post({ type: 'openLink', href });
      }
    },
    openLinkHint: state.saveHint.startsWith('Cmd') ? 'Cmd+click to open' : 'Ctrl+click to open',
  });

  const allowDrop = (event: DragEvent) => {
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  };
  document.addEventListener('dragover', allowDrop);
  document.addEventListener('drop', (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      event.preventDefault();
      void attachFile(file);
      return;
    }
    const uris = droppedImageUris(event.dataTransfer);
    if (uris.length > 0) {
      event.preventDefault();
      post({ type: 'dropUris', uris });
    }
  });

  const repositoryPicker: SearchPicker = createSearchPicker({
    id: 'repository',
    ariaLabel: 'Repository',
    onChange: (value) => {
      state = { ...state, repository: value };
      const branches = value ? (state.repoBranches[value] ?? state.branches) : state.branches;
      const head = value ? (state.repoHeads[value] ?? UNCLASSIFIED) : branchPicker.getValue();
      branchPicker.setOptions(
        branches.map((branch) => ({
          id: branch.id,
          label: branch.deleted ? `${branch.label} (deleted)` : branch.label,
          hint: branch.current ? 'current' : branch.count ? `${branch.count} notes` : undefined,
          current: branch.current,
        })),
        head,
      );
      syncScope();
      scheduleDraft();
    },
  });
  const branchPicker: SearchPicker = createSearchPicker({
    id: 'scope',
    ariaLabel: 'Branch',
    onChange: () => {
      syncScope();
      scheduleDraft();
    },
  });
  repositoryWrap.append(repositoryPicker.root);
  scopeWrap.append(branchPicker.root);

  const payload = (): DraftPayload => {
    const chosen = addingTag ? tagInput.value : tag.value;
    const scope = branchPicker.getValue() || UNCLASSIFIED;
    return {
      text: editor.getText(),
      scope,
      repository:
        scope === UNCLASSIFIED
          ? null
          : state.showRepositoryPicker
            ? repositoryPicker.getValue() || null
            : state.repository ?? state.repositories[0]?.id ?? null,
      priority: priority.value as Priority,
      tag: chosen && chosen !== ADD_TAG ? chosen : null,
      remind: remind.checked,
      interval: reminderState.preferredInterval,
      customMinutes: readMinutes(customMinutes.value),
      remindDate: remindDate.value || null,
      remindTime: remindTime.value || null,
    };
  };

  const scheduleDraft = () => {
    if (state.editing) {
      return;
    }
    window.clearTimeout(draftTimer);
    draftTimer = window.setTimeout(() => post({ type: 'draft', draft: payload() }), 200);
  };

  const showValidation = (message: string) => {
    validation.textContent = message;
  };

  const syncPriority = () => {
    priorityDot.className = `adornment dot ${priority.value}`;
    scopeClass(priority.parentElement, priority.value !== 'none');
  };

  const syncScope = () => {
    scopeClass(scopeWrap, branchPicker.getValue() !== UNCLASSIFIED);
  };

  const syncGit = (next: QuickNoteState) => {
    const repository = repositoryPicker.getValue() || next.repository;
    const scope = branchPicker.getValue() || next.scope;
    state = {
      ...state,
      repositories: next.repositories,
      branches: next.branches,
      repoBranches: next.repoBranches,
      repoHeads: next.repoHeads,
      showRepositoryPicker: next.showRepositoryPicker,
      repository,
      scope,
    };
    fillPickers(state);
    const repoId = repositoryPicker.getValue();
    const branches = repoId ? (state.repoBranches[repoId] ?? state.branches) : state.branches;
    branchPicker.setOptions(
      branches.map((branch) => ({
        id: branch.id,
        label: branch.deleted ? `${branch.label} (deleted)` : branch.label,
        hint: branch.current ? 'current' : branch.count ? `${branch.count} ${branch.count === 1 ? 'note' : 'notes'}` : undefined,
        current: branch.current,
      })),
      scope,
    );
    syncScope();
  };

  const fillPickers = (next: QuickNoteState) => {
    repositoryField.hidden = !next.showRepositoryPicker;
    const repoOptions = next.repositories.map((repo) => ({ id: repo.id, label: repo.label }));
    if (next.editing && !next.repository && next.scope !== UNCLASSIFIED) {
      repoOptions.unshift({ id: '', label: 'Unassigned' });
    }
    repositoryPicker.setOptions(repoOptions, next.repository ?? (next.editing ? '' : next.repositories[0]?.id ?? ''));
    branchPicker.setOptions(
      next.branches.map((branch) => ({
        id: branch.id,
        label: branch.deleted ? `${branch.label} (deleted)` : branch.label,
        hint: branch.current ? 'current' : branch.count ? `${branch.count} ${branch.count === 1 ? 'note' : 'notes'}` : undefined,
        current: branch.current,
      })),
      next.scope,
    );
  };

  const commitTag = () => {
    const label = tagInput.value.replace(/\s+/g, ' ').trim().replace(/^#/, '').trim();
    addingTag = false;
    tagInput.hidden = true;
    tagWrap.hidden = false;
    if (label && !state.tags.includes(label)) {
      state = { ...state, tags: [...state.tags, label].sort((a, b) => a.localeCompare(b)) };
    }
    fillTags(state, label);
    scheduleDraft();
    tag.focus();
  };

  const beginAddTag = () => {
    addingTag = true;
    tagWrap.hidden = true;
    tagInput.hidden = false;
    tagInput.value = '';
    tagInput.focus();
  };

  const apply = (next: QuickNoteState) => {
    state = next;
    vscode.setState({ editingId: next.editingId } satisfies QuickNotePersistedState);
    addingTag = false;
    tagInput.hidden = true;
    tagWrap.hidden = false;
    editor.setAttachmentUris(next.attachmentUris);
    if (editor.getText() !== next.text) {
      editor.setText(next.text);
    }
    fillPickers(next);
    fillSelect(
      priority,
      PRIORITIES.map((id) => ({ value: id, label: PRIORITY_LABEL[id] })),
      next.priority,
    );
    fillTags(next, next.tag ?? '');
    remind.checked = next.remind;
    reminderState = createReminderToggleState({
      remind: next.remind,
      interval: next.interval,
      preferredInterval: next.preferredInterval,
      remindDate: next.remindDate,
      remindTime: next.remindTime,
    });
    syncIntervalOptions();
    customMinutes.value = String(next.customMinutes);
    remindDate.min = next.todayDate;
    remindDate.value = reminderState.remindDate;
    remindTime.value = reminderState.remindTime;
    syncCustom();
    syncDate();
    saveHint.textContent = next.saveHint;
    returnLine.textContent = next.returnFile
      ? `Esc to close · returns right back to ${next.returnFile}`
      : 'Esc to close · returns right back to the editor';
    syncPriority();
    syncScope();
    syncCompletionButtons(next);
    showValidation('');
    editor.focus();
  };

  const submit = (type: 'save' | 'markDone' | 'reopen') => {
    const draft = payload();
    const unchangedDateTime =
      state.editing && draft.remindDate === state.remindDate && draft.remindTime === state.remindTime;
    const error = validateNoteInput(draft, { allowUnchangedDateTime: unchangedDateTime });
    if (error) {
      showValidation(error);
      if (!draft.text.trim()) {
        editor.focus();
      } else if (draft.remind && draft.interval === 'custom') {
        customMinutes.focus();
      } else if (draft.remind && draft.interval === 'date') {
        remindDate.focus();
      }
      return;
    }
    window.clearTimeout(draftTimer);
    post({ type, draft });
  };

  const cancel = () => {
    window.clearTimeout(draftTimer);
    post({ type: 'cancel', draft: payload() });
  };

  const attachFile = async (file: File) => {
    if (file.type && !file.type.startsWith('image/')) {
      showValidation('Only image files can be attached.');
      return;
    }
    try {
      const prepared = await prepareImage(file);
      const attached = await requestAttach(prepared);
      editor.insertImage(attached.id, attached.uri, file.name.replace(/\.[^.]+$/, ''));
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      showValidation(/image/i.test(message) && !/decode|source/i.test(message) ? message : 'Only image files can be attached.');
    }
  };

  const requestAttach = (prepared: { mime: string; dataBase64: string; width: number }) =>
    new Promise<{ id: string; uri: string }>((resolve, reject) => {
      pendingImage = resolve;
      post({
        type: 'attachImage',
        mime: prepared.mime,
        name: 'image',
        dataBase64: prepared.dataBase64,
        width: prepared.width,
      });
      window.setTimeout(() => {
        if (pendingImage === resolve) {
          pendingImage = undefined;
          reject(new Error('The image could not be attached.'));
        }
      }, 8000);
    });

  priority.addEventListener('change', () => {
    syncPriority();
    scheduleDraft();
  });
  tag.addEventListener('change', () => {
    if (tag.value === ADD_TAG) {
      beginAddTag();
      return;
    }
    scheduleDraft();
  });
  tagInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      commitTag();
    }
  });
  tagInput.addEventListener('blur', () => {
    if (addingTag) {
      commitTag();
    }
  });
  remind.addEventListener('change', () => {
    reminderState = toggleRemindControl(reminderState, remind.checked);
    syncIntervalOptions();
    remindDate.value = reminderState.remindDate;
    remindTime.value = reminderState.remindTime;
    syncCustom();
    syncDate();
    scheduleDraft();
  });
  interval.addEventListener('change', () => {
    reminderState = selectIntervalControl(reminderState, interval.value as IntervalId);
    syncCustom();
    syncDate();
    scheduleDraft();
    if (interval.value === 'custom') {
      customMinutes.focus();
    }
    if (remind.checked && interval.value === 'date') {
      remindDate.focus();
    }
  });
  customMinutes.addEventListener('input', scheduleDraft);
  const updatePickedDateTime = () => {
    reminderState = {
      ...reminderState,
      remindDate: remindDate.value,
      remindTime: remindTime.value,
    };
  };
  remindDate.addEventListener('input', updatePickedDateTime);
  remindTime.addEventListener('input', updatePickedDateTime);
  remindDate.addEventListener('change', () => {
    updatePickedDateTime();
    scheduleDraft();
  });
  remindTime.addEventListener('change', () => {
    updatePickedDateTime();
    scheduleDraft();
  });
  attachButton.addEventListener('click', () => post({ type: 'pickImage' }));
  required<HTMLButtonElement>('save').addEventListener('click', () => submit('save'));
  required<HTMLButtonElement>('cancel').addEventListener('click', cancel);
  markDoneButton.addEventListener('click', () => submit('markDone'));
  reopenButton.addEventListener('click', () => submit('reopen'));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (repositoryPicker.close() || branchPicker.close()) {
        event.preventDefault();
        return;
      }
      const preview = document.querySelector('.image-preview');
      if (preview instanceof HTMLElement && !preview.hidden) {
        preview.hidden = true;
        event.preventDefault();
        return;
      }
      event.preventDefault();
      cancel();
      return;
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit('save');
    }
  });
  window.addEventListener('message', (event: MessageEvent) => {
    const message = parseHostToQuickNote(event.data);
    if (!message) {
      return;
    }
    if (message.type === 'invalid') {
      showValidation(message.message);
      editor.focus();
      return;
    }
    if (message.type === 'imageRejected') {
      showValidation(message.message);
      pendingImage = undefined;
      return;
    }
    if (message.type === 'processImage') {
      const bytes = Uint8Array.from(atob(message.dataBase64), (char) => char.charCodeAt(0));
      void attachFile(new File([bytes], message.name, { type: message.mime }));
      return;
    }
    if (message.type === 'imageAttached') {
      if (pendingImage) {
        pendingImage({ id: message.id, uri: message.uri });
        pendingImage = undefined;
      } else {
        editor.insertImage(message.id, message.uri, 'image');
      }
      return;
    }
    if (message.state.revision !== state.revision) {
      apply(message.state);
      return;
    }
    syncGit(message.state);
  });

  function syncIntervalOptions(): void {
    fillSelect(
      interval,
      intervalOptionsForRemind(reminderState.remind).map((item) => ({ value: item.id, label: item.label })),
      reminderState.visibleInterval,
    );
  }

  function syncCustom(): void {
    customWrap.hidden = interval.value !== 'custom';
  }

  function syncDate(): void {
    dateWrap.hidden = !(remind.checked && interval.value === 'date');
  }

  function syncCompletionButtons(next: QuickNoteState): void {
    markDoneButton.hidden = !(next.editing && !next.completed);
    reopenButton.hidden = !(next.editing && next.completed);
  }

  apply(state);
  post({ type: 'ready' });
}

function fillTags(state: QuickNoteState, selected: string): void {
  const tag = required<HTMLSelectElement>('tag');
  const options = [
    { value: '', label: 'None' },
    ...state.tags.map((item) => ({ value: item, label: item })),
    { value: ADD_TAG, label: 'Add tag…' },
  ];
  fillSelect(tag, options, selected);
}

function fillSelect(select: HTMLSelectElement, options: { value: string; label: string }[], value: string): void {
  select.replaceChildren();
  for (const option of options) {
    const node = document.createElement('option');
    node.value = option.value;
    node.textContent = option.label;
    select.append(node);
  }
  select.value = options.some((option) => option.value === value) ? value : (options[0]?.value ?? '');
}

function scopeClass(node: HTMLElement | null, on: boolean): void {
  node?.classList.toggle('has-adornment', on);
}

function readState(): QuickNoteState {
  return window.__PINGNOTES_STATE__ as QuickNoteState;
}

function required<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing #${id}`);
  }
  return node as T;
}

function readMinutes(value: string): number | null {
  if (!value.trim()) {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

async function prepareImage(file: File): Promise<{ mime: string; dataBase64: string; width: number }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Only image files can be attached.');
  }
  let width = bitmap.width;
  let height = bitmap.height;
  if (width > MAX_WIDTH) {
    const scale = MAX_WIDTH / width;
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }
  let mime = file.type === 'image/png' || file.type === 'image/gif' || file.type === 'image/webp' ? file.type : 'image/jpeg';
  let blob = await encodeBitmap(bitmap, width, height, mime, 0.9);
  while (blob.size > MAX_BYTES && width > 320) {
    width = Math.max(320, Math.round(width * 0.8));
    height = Math.max(1, Math.round(bitmap.height * (width / bitmap.width)));
    mime = 'image/jpeg';
    blob = await encodeBitmap(bitmap, width, height, mime, 0.82);
  }
  if (blob.size > MAX_BYTES) {
    throw new Error('Images must be 5 MB or smaller.');
  }
  const buffer = await blob.arrayBuffer();
  return { mime, dataBase64: bufferToBase64(buffer), width };
}

async function encodeBitmap(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  mime: string,
  quality: number,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('That image could not be read.');
  }
  context.drawImage(bitmap, 0, 0, width, height);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('That image could not be read.'))), mime, quality);
  });
}

function droppedImageUris(data: DataTransfer | null): string[] {
  if (!data) {
    return [];
  }
  const raw = [data.getData('application/vnd.code.uri-list'), data.getData('text/uri-list'), data.getData('text/plain')]
    .filter(Boolean)
    .join('\n');
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && /\.(png|jpe?g|gif|webp)(\?|$)/i.test(line));
}

function bufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

const scopeIcon = document.getElementById('scope-icon');
if (scopeIcon && scopeIcon.childElementCount === 0) {
  scopeIcon.append(svgIcon(ICON.branch, 12));
}

boot();

