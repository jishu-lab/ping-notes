import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { PingNotesConfig } from '../../config';
import { ATTACHMENT_MAX_BYTES, VIEWS } from '../../constants';
import type { GitWorkspaceState } from '../../types';
import { noopLogger, runSafely, type Logger } from '../../util/logger';
import { createNonce } from '../../util/nonce';
import { attachmentIdsInText } from '../../util/markdown';
import { openableExternalUrl } from '../../util/links';
import type { NoteStore } from '../../store/note-store';
import { attachmentsDir, findAttachmentFile, saveAttachment } from '../../store/attachments';
import {
  parseQuickNoteMessage,
  parseQuickNotePersistedState,
  type HostToQuickNote,
} from '../messages';
import { applyQuickNoteMessage } from './actions';
import { renderQuickNoteHtml } from './document';
import { buildQuickNoteState } from './state';

interface EditorAnchor {
  uri: vscode.Uri;
  selection: vscode.Selection;
  viewColumn: vscode.ViewColumn | undefined;
}

export class QuickNotePanel implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private editingId: string | undefined;
  private anchor: EditorAnchor | undefined;
  private revision = 0;
  private heldAttachments: string[] = [];
  private panelSubscriptions: vscode.Disposable[] = [];

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly store: NoteStore,
    private readonly currentBranch: () => string,
    private readonly gitState: () => GitWorkspaceState,
    private readonly notesPath: string,
    private readonly config: () => PingNotesConfig,
    private readonly flash: (message: string) => void,
    private readonly logger: Logger = noopLogger,
    private readonly onRefresh: () => void = () => undefined,
  ) {}

  heldAttachmentIds(): string[] {
    return [...this.heldAttachments];
  }

  register(): vscode.Disposable {
    return vscode.window.registerWebviewPanelSerializer(VIEWS.quickNotePanel, {
      deserializeWebviewPanel: async (panel, persisted) => {
        const restored = parseQuickNotePersistedState(persisted);
        this.editingId = restored.editingId && this.store.get(restored.editingId) ? restored.editingId : undefined;
        this.revision += 1;
        this.attach(panel);
      },
    });
  }

  refreshGit(): void {
    if (this.panel) {
      this.postState();
    }
  }

  async open(noteId?: string): Promise<void> {
    if (noteId && !this.store.get(noteId)) {
      noteId = undefined;
    }
    this.editingId = noteId;
    this.revision += 1;
    if (!this.panel) {
      this.captureAnchor();
      const panel = vscode.window.createWebviewPanel(VIEWS.quickNotePanel, 'Quick Note', vscode.ViewColumn.Active, {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: this.resourceRoots(),
      });
      panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, 'media', 'icon.svg');
      this.attach(panel);
      return;
    }
    this.panel.reveal(vscode.ViewColumn.Active);
    this.postState();
  }

  dispose(): void {
    this.disposePanelSubscriptions();
    this.panel?.dispose();
    this.panel = undefined;
    this.editingId = undefined;
    this.anchor = undefined;
    this.heldAttachments = [];
  }

  private resourceRoots(): vscode.Uri[] {
    return [
      vscode.Uri.joinPath(this.context.extensionUri, 'dist'),
      vscode.Uri.file(attachmentsDir(this.notesPath)),
    ];
  }

  private attach(panel: vscode.WebviewPanel): void {
    this.disposePanelSubscriptions();
    this.panel = panel;
    const webview = panel.webview;
    webview.options = {
      enableScripts: true,
      localResourceRoots: this.resourceRoots(),
    };
    webview.html = this.html(webview);
    this.panelSubscriptions = [
      webview.onDidReceiveMessage((message) => {
        runSafely(this.logger, 'QuickNotePanel.onMessage', () => this.onMessage(message));
      }),
      panel.onDidDispose(() => {
        this.disposePanelSubscriptions();
        this.panel = undefined;
        this.editingId = undefined;
        this.heldAttachments = [];
        this.restoreAnchor();
      }),
    ];
  }

  private disposePanelSubscriptions(): void {
    this.panelSubscriptions.forEach((item) => item.dispose());
    this.panelSubscriptions = [];
  }

  private html(webview: vscode.Webview): string {
    const script = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview', 'quick-note.js'),
    );
    const nonce = createNonce();
    return renderQuickNoteHtml({
      nonce,
      cspSource: webview.cspSource,
      scriptUri: script.toString(),
      state: this.state(webview, nonce),
    });
  }

  private state(webview = this.panel?.webview, nonce = '') {
    const note = this.editingId ? (this.store.get(this.editingId) ?? null) : null;
    return buildQuickNoteState({
      revision: this.revision,
      note,
      draft: note ? null : this.store.draft(),
      currentBranch: this.currentBranch(),
      git: this.gitState(),
      notes: this.store.notes(),
      defaultInterval: this.config().defaultInterval,
      defaultCustomMinutes: this.config().customMinutes,
      returnFile: this.anchor ? path.basename(this.anchor.uri.fsPath) : null,
      isMac: process.platform === 'darwin',
      now: new Date(),
      attachmentUris: webview ? this.attachmentUris(webview) : {},
      cspNonce: nonce,
    });
  }

  private attachmentUris(webview: vscode.Webview): Record<string, string> {
    const ids = new Set<string>();
    for (const note of this.store.notes()) {
      for (const id of attachmentIdsInText(note.text)) {
        ids.add(id);
      }
    }
    const draft = this.store.draft();
    if (draft) {
      for (const id of attachmentIdsInText(draft.text)) {
        ids.add(id);
      }
    }
    for (const id of this.heldAttachments) {
      ids.add(id);
    }
    const uris: Record<string, string> = {};
    for (const id of ids) {
      const filePath = resolveAttachmentPath(this.notesPath, id);
      if (filePath) {
        uris[id] = webview.asWebviewUri(vscode.Uri.file(filePath)).toString();
      }
    }
    return uris;
  }

  private post(message: HostToQuickNote): void {
    void this.panel?.webview.postMessage(message);
  }

  private postState(): void {
    this.post({ type: 'state', state: this.state() });
  }

  private async onMessage(message: unknown): Promise<void> {
    const parsed = parseQuickNoteMessage(message);
    if (!parsed) {
      return;
    }
    if (parsed.type === 'ready') {
      this.postState();
      return;
    }
    if (parsed.type === 'holdAttachments') {
      this.heldAttachments = parsed.ids;
      return;
    }
    if (parsed.type === 'pickImage') {
      await this.pickImage();
      return;
    }
    if (parsed.type === 'attachImage') {
      await this.saveIncomingImage(parsed.dataBase64, parsed.mime);
      return;
    }
    if (parsed.type === 'dropUris') {
      await this.readDroppedUris(parsed.uris);
      return;
    }
    if (parsed.type === 'openLink') {
      const href = openableExternalUrl(parsed.href);
      if (href) {
        await vscode.env.openExternal(vscode.Uri.parse(href));
      }
      return;
    }
    const result = await applyQuickNoteMessage(this.store, this.editingId, parsed);
    if (result.status === 'invalid') {
      this.post({ type: 'invalid', message: result.message });
      return;
    }
    if (result.status === 'closed') {
      if (result.flash) {
        this.flash(result.flash);
      }
      if (result.warning) {
        this.onRefresh();
        void vscode.window.showWarningMessage(result.warning);
      }
      this.panel?.dispose();
    }
  }

  private async pickImage(): Promise<void> {
    const picked = await vscode.window.showOpenDialog({
      canSelectMany: false,
      filters: { Images: ['png', 'jpg', 'jpeg', 'gif', 'webp'] },
      openLabel: 'Attach',
    });
    const file = picked?.[0];
    if (!file) {
      return;
    }
    try {
      const data = await vscode.workspace.fs.readFile(file);
      this.post({
        type: 'processImage',
        mime: mimeFromPath(file.fsPath),
        name: path.basename(file.fsPath),
        dataBase64: Buffer.from(data).toString('base64'),
      });
    } catch (error) {
      this.post({ type: 'imageRejected', message: error instanceof Error ? error.message : 'That image could not be attached.' });
    }
  }

  private async readDroppedUris(uris: readonly string[]): Promise<void> {
    for (const raw of uris) {
      try {
        const uri = vscode.Uri.parse(raw);
        const data = await vscode.workspace.fs.readFile(uri);
        this.post({
          type: 'processImage',
          mime: mimeFromPath(uri.fsPath),
          name: path.basename(uri.fsPath),
          dataBase64: Buffer.from(data).toString('base64'),
        });
      } catch (error) {
        this.post({
          type: 'imageRejected',
          message: error instanceof Error ? error.message : 'That image could not be attached.',
        });
      }
    }
  }

  private async saveIncomingImage(dataBase64: string, mime: string): Promise<void> {
    try {
      const buffer = Buffer.from(dataBase64, 'base64');
      if (buffer.byteLength > ATTACHMENT_MAX_BYTES) {
        throw new Error('Images must be 5 MB or smaller.');
      }
      const saved = await saveAttachment(this.notesPath, buffer, mime);
      this.heldAttachments = [...new Set([...this.heldAttachments, saved.id])];
      const filePath = await findAttachmentFile(this.notesPath, saved.id);
      if (!filePath || !this.panel) {
        throw new Error('That image could not be attached.');
      }
      this.post({
        type: 'imageAttached',
        id: saved.id,
        uri: this.panel.webview.asWebviewUri(vscode.Uri.file(filePath)).toString(),
      });
    } catch (error) {
      this.post({
        type: 'imageRejected',
        message: error instanceof Error ? error.message : 'That image could not be attached.',
      });
    }
  }

  private captureAnchor(): void {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      this.anchor = undefined;
      return;
    }
    this.anchor = {
      uri: editor.document.uri,
      selection: new vscode.Selection(editor.selection.start, editor.selection.end),
      viewColumn: editor.viewColumn,
    };
  }

  private restoreAnchor(): void {
    const anchor = this.anchor;
    this.anchor = undefined;
    if (!anchor) {
      return;
    }
    void vscode.window
      .showTextDocument(anchor.uri, {
        viewColumn: anchor.viewColumn,
        selection: anchor.selection,
        preview: false,
        preserveFocus: false,
      })
      .then(
        (editor) => {
          editor.selection = anchor.selection;
          editor.revealRange(anchor.selection, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
        },
        () => undefined,
      );
  }
}

function resolveAttachmentPath(notesPath: string, id: string): string | undefined {
  for (const ext of ['png', 'jpg', 'jpeg', 'gif', 'webp']) {
    const filePath = path.join(attachmentsDir(notesPath), `${id}.${ext}`);
    if (existsSync(filePath)) {
      return filePath;
    }
  }
  return undefined;
}

function mimeFromPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') {
    return 'image/jpeg';
  }
  if (ext === '.gif') {
    return 'image/gif';
  }
  if (ext === '.webp') {
    return 'image/webp';
  }
  return 'image/png';
}
