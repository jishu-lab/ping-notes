import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { STORAGE_KEYS } from '../../constants';
import type { GitWorkspaceState } from '../../types';
import type { NoteStore } from '../../store/note-store';
import { attachmentsDir } from '../../store/attachments';
import { parseScopeKey } from '../../git/scope';
import { NoteNotFoundError, NoteStoreReadOnlyError } from '../../util/errors';
import { noopLogger, runSafely, type Logger } from '../../util/logger';
import { createNonce } from '../../util/nonce';
import { parseSidebarMessage, type HostToSidebar, type SidebarViewState } from '../messages';
import { renderSidebarHtml } from './document';
import { applySidebarMessage, normalizeSidebarUi, sidebarModelFor, type SidebarUiState } from './session';

export class NotesSidebarProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private viewSubscriptions: vscode.Disposable[] = [];
  private uiState: SidebarUiState | undefined;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly store: NoteStore,
    private readonly currentBranch: () => string,
    private readonly gitState: () => GitWorkspaceState,
    private readonly notesPath: string,
    private readonly openQuickNote: (noteId?: string) => void,
    private readonly flash: (message: string) => void,
    private readonly logger: Logger = noopLogger,
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.disposeViewSubscriptions();
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.context.extensionUri, 'dist'),
        vscode.Uri.file(attachmentsDir(this.notesPath)),
      ],
    };
    webviewView.webview.html = this.html(webviewView.webview);
    this.viewSubscriptions = [
      webviewView.webview.onDidReceiveMessage((message) => {
        runSafely(this.logger, 'NotesSidebarProvider.onMessage', () => this.onMessage(message));
      }),
      webviewView.onDidDispose(() => {
        this.disposeViewSubscriptions();
        this.view = undefined;
      }),
    ];
    this.refresh();
  }

  refresh(): void {
    if (!this.view) {
      return;
    }
    this.updateBadge();
    const message: HostToSidebar = { type: 'state', state: this.viewState() };
    void this.view.webview.postMessage(message);
  }

  dispose(): void {
    this.disposeViewSubscriptions();
    this.view = undefined;
  }

  private disposeViewSubscriptions(): void {
    this.viewSubscriptions.forEach((item) => item.dispose());
    this.viewSubscriptions = [];
  }

  private html(webview: vscode.Webview): string {
    const script = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview', 'sidebar.js'));
    return renderSidebarHtml({
      nonce: createNonce(),
      cspSource: webview.cspSource,
      scriptUri: script.toString(),
      state: this.viewState(),
    });
  }

  private viewState(): SidebarViewState {
    const ui = this.ui();
    return {
      model: sidebarModelFor(this.store.notes(), ui, this.currentBranch(), new Date(), this.gitState()),
      expanded: ui.expanded,
      captureHint: process.platform === 'darwin' ? 'Cmd+Alt+N' : 'Ctrl+Alt+N',
      thumbnails: this.thumbnails(this.view?.webview),
    };
  }

  private thumbnails(webview: vscode.Webview | undefined): Record<string, string> {
    if (!webview) {
      return {};
    }
    const uris: Record<string, string> = {};
    for (const note of this.store.notes()) {
      const id = /attachment:([A-Za-z0-9._-]+)/.exec(note.text)?.[1];
      if (!id || uris[id]) {
        continue;
      }
      for (const ext of ['png', 'jpg', 'jpeg', 'gif', 'webp']) {
        const filePath = path.join(attachmentsDir(this.notesPath), `${id}.${ext}`);
        if (existsSync(filePath)) {
          uris[id] = webview.asWebviewUri(vscode.Uri.file(filePath)).toString();
          break;
        }
      }
    }
    return uris;
  }

  private async onMessage(message: unknown): Promise<void> {
    const parsed = parseSidebarMessage(message);
    if (!parsed || parsed.type === 'ready') {
      if (parsed?.type === 'ready') {
        this.refresh();
      }
      return;
    }
    if (parsed.type === 'capture') {
      this.openQuickNote();
      return;
    }
    if (parsed.type === 'open') {
      this.openQuickNote(parsed.id);
      return;
    }
    if (parsed.type === 'filter' || parsed.type === 'tag' || parsed.type === 'sort' || parsed.type === 'toggleBranch' || parsed.type === 'toggleRepo') {
      await this.updateUi(applySidebarMessage(this.ui(), parsed));
      return;
    }
    try {
      if (parsed.type === 'done') {
        await this.store.complete(parsed.id);
        this.flash('Note completed');
        return;
      }
      if (parsed.type === 'delete') {
        const removed = await this.store.remove(parsed.id);
        const choice = await vscode.window.showInformationMessage('Note deleted', 'Undo');
        if (choice === 'Undo') {
          await this.store.restore(removed);
        }
        return;
      }
      if (parsed.type === 'snooze') {
        await this.store.snooze([parsed.id], parsed.minutes);
        this.flash(parsed.minutes === 30 ? 'Snoozed for 30 minutes' : 'Snoozed for 1 hour');
        return;
      }
      if (parsed.type === 'move') {
        const parsedScope = parseScopeKey(parsed.scope);
        await this.store.move(parsed.id, parsedScope.scope, parsed.repository ?? parsedScope.repository);
        this.flash(parsedScope.scope === 'unclassified' ? 'Moved to Unclassified' : `Moved to ${parsedScope.scope}`);
        return;
      }
      await this.store.setPriority(parsed.id, parsed.priority);
      this.flash('Priority updated');
    } catch (error) {
      if (error instanceof NoteNotFoundError) {
        this.refresh();
        return;
      }
      if (error instanceof NoteStoreReadOnlyError) {
        this.notifyReadOnly(error);
        return;
      }
      throw error;
    }
  }

  private notifyReadOnly(error: NoteStoreReadOnlyError): void {
    if (error.reason === 'load-failed') {
      void vscode.window.showErrorMessage(error.message, 'Retry Load').then((choice) => {
        if (choice !== 'Retry Load') {
          return;
        }
        runSafely(this.logger, 'NotesSidebarProvider.reload', async () => {
          try {
            await this.store.reload();
            if (this.store.loadWarning) {
              void vscode.window.showWarningMessage(this.store.loadWarning);
            } else {
              this.flash('Notes reloaded');
            }
          } catch (reloadError) {
            this.logger.error('Failed to reload notes.json', reloadError);
            void vscode.window.showErrorMessage(
              this.store.readOnlyMessage ?? 'PingNotes still could not read notes.json.',
            );
          }
        });
      });
      return;
    }
    void vscode.window.showErrorMessage(error.message);
  }

  private updateBadge(): void {
    if (!this.view) {
      return;
    }
    const count = this.store.openNotes().length;
    this.view.badge = count > 0 ? { value: count, tooltip: count === 1 ? '1 open note' : `${count} open notes` } : undefined;
  }

  private ui(): SidebarUiState {
    if (!this.uiState) {
      this.uiState = normalizeSidebarUi(
        this.context.workspaceState.get<Partial<SidebarUiState>>(STORAGE_KEYS.sidebarUi),
      );
    }
    return this.uiState;
  }

  private async updateUi(next: SidebarUiState): Promise<void> {
    this.uiState = next;
    this.refresh();
    await this.context.workspaceState.update(STORAGE_KEYS.sidebarUi, next);
  }
}
