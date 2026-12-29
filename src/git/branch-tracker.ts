import * as path from 'node:path';
import * as vscode from 'vscode';
import { GIT_DISCOVERY_SETTLE_MS, GIT_DISCOVERY_TIMEOUT_MS, UNCLASSIFIED } from '../constants';
import type { GitRepositoryInfo, GitWorkspaceState } from '../types';
import { noopLogger, type Logger } from '../util/logger';
import { currentScope, documentUriForRepository, isFileDocumentUri, selectRepository } from './branch';
import { GIT_REF_HEAD, type GitApi, type GitExtensionApi, type GitRepository } from './api';
import { scopeKey } from './scope';

export class BranchTracker implements vscode.Disposable {
  private api: GitApi | undefined;
  private scope = UNCLASSIFIED;
  private published = false;
  private disposed = false;
  private gitReady = false;
  private discovered = false;
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  private timeoutTimer: ReturnType<typeof setTimeout> | undefined;
  private repositories: GitRepositoryInfo[] = [];
  private activeRepositoryId: string | null = null;
  private lastFileUri: string | undefined;
  private discoveryWaiters: Array<(state: GitWorkspaceState) => void> = [];
  private readonly disposables: vscode.Disposable[] = [];
  private readonly apiEvents: vscode.Disposable[] = [];
  private readonly repoSubscriptions: vscode.Disposable[] = [];
  private readonly emitter = new vscode.EventEmitter<string>();
  private readonly stateEmitter = new vscode.EventEmitter<GitWorkspaceState>();
  readonly onDidChangeScope = this.emitter.event;
  readonly onDidChangeState = this.stateEmitter.event;
  readonly onDidSettleDiscovery: vscode.Event<GitWorkspaceState>;
  private readonly settleEmitter = new vscode.EventEmitter<GitWorkspaceState>();

  constructor(private readonly logger: Logger = noopLogger) {
    this.disposables.push(this.emitter, this.stateEmitter, this.settleEmitter);
    this.onDidSettleDiscovery = this.settleEmitter.event;
  }

  getScope(): string {
    return this.scope;
  }

  whenDiscovered(): Promise<GitWorkspaceState> {
    if (this.discovered) {
      return Promise.resolve(this.getState());
    }
    return new Promise((resolve) => {
      this.discoveryWaiters.push(resolve);
    });
  }

  getState(): GitWorkspaceState {
    return {
      repositories: this.repositories.map((repo) => ({ ...repo, branches: [...repo.branches] })),
      activeRepositoryId: this.activeRepositoryId,
      activeBranch: this.repositories.find((repo) => repo.id === this.activeRepositoryId)?.headName ?? UNCLASSIFIED,
      discovered: this.discovered,
    };
  }

  async start(): Promise<void> {
    if (this.disposed) {
      return;
    }
    const extension = vscode.extensions.getExtension<GitExtensionApi>('vscode.git');
    if (!extension) {
      this.markDiscovered();
      this.publish();
      return;
    }
    let git: GitExtensionApi;
    try {
      git = extension.isActive ? extension.exports : await extension.activate();
    } catch (error) {
      this.logger.error('Failed to activate vscode.git extension', error);
      this.markDiscovered();
      this.publish();
      return;
    }
    if (this.disposed) {
      return;
    }
    const attach = () => {
      if (this.disposed) {
        return;
      }
      this.api = git.enabled ? git.getAPI(1) : undefined;
      this.gitReady = true;
      this.bindRepositories();
    };
    this.disposables.push(git.onDidChangeEnablement(attach));
    this.rememberActiveFile();
    this.disposables.push(vscode.window.onDidChangeActiveTextEditor(() => this.publish()));
    this.timeoutTimer = setTimeout(() => this.markDiscovered(), GIT_DISCOVERY_TIMEOUT_MS);
    attach();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.settleTimer) {
      clearTimeout(this.settleTimer);
    }
    if (this.timeoutTimer) {
      clearTimeout(this.timeoutTimer);
    }
    this.repoSubscriptions.forEach((item) => item.dispose());
    this.repoSubscriptions.length = 0;
    this.apiEvents.forEach((item) => item.dispose());
    this.apiEvents.length = 0;
    this.disposables.forEach((item) => item.dispose());
    this.disposables.length = 0;
  }

  private bindRepositories(): void {
    this.apiEvents.forEach((item) => item.dispose());
    this.apiEvents.length = 0;
    if (this.disposed || !this.api) {
      void this.refreshRepositories();
      return;
    }
    this.apiEvents.push(
      this.api.onDidOpenRepository(() => {
        void this.refreshRepositories();
      }),
      this.api.onDidCloseRepository(() => {
        void this.refreshRepositories();
      }),
    );
    void this.refreshRepositories();
  }

  private async refreshRepositories(): Promise<void> {
    this.repoSubscriptions.forEach((item) => item.dispose());
    this.repoSubscriptions.length = 0;
    if (this.disposed) {
      return;
    }
    for (const repo of this.api?.repositories ?? []) {
      this.repoSubscriptions.push(repo.state.onDidChange(() => {
        void this.refreshRepositories();
      }));
    }
    this.repositories = await Promise.all((this.api?.repositories ?? []).map((repo) => readRepository(repo)));
    this.publish();
    this.scheduleSettle();
  }

  private scheduleSettle(): void {
    if (this.discovered || !this.gitReady) {
      return;
    }
    if (this.settleTimer) {
      clearTimeout(this.settleTimer);
    }
    this.settleTimer = setTimeout(() => this.markDiscovered(), GIT_DISCOVERY_SETTLE_MS);
  }

  private markDiscovered(): void {
    if (this.disposed || this.discovered) {
      return;
    }
    this.discovered = true;
    if (this.settleTimer) {
      clearTimeout(this.settleTimer);
    }
    if (this.timeoutTimer) {
      clearTimeout(this.timeoutTimer);
    }
    const state = this.getState();
    this.settleEmitter.fire(state);
    this.stateEmitter.fire(state);
    const waiters = this.discoveryWaiters;
    this.discoveryWaiters = [];
    for (const waiter of waiters) {
      waiter(state);
    }
  }

  private rememberActiveFile(): void {
    const active = vscode.window.activeTextEditor?.document.uri;
    if (active && active.scheme === 'file') {
      this.lastFileUri = active.toString();
      return;
    }
    if (this.lastFileUri) {
      return;
    }
    const visible = this.visibleFileUris()[0];
    if (visible) {
      this.lastFileUri = visible;
    }
  }

  private visibleFileUris(): string[] {
    const uris = vscode.window.visibleTextEditors
      .map((editor) => editor.document.uri.toString())
      .filter((uri) => isFileDocumentUri(uri));
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        const input = tab.input;
        if (input instanceof vscode.TabInputText && isFileDocumentUri(input.uri.toString())) {
          uris.push(input.uri.toString());
        }
      }
    }
    return uris;
  }

  private publish(): void {
    if (this.disposed) {
      return;
    }
    const repos = this.repositories.map((repo) => ({
      rootUri: repo.id,
      headName: repo.headName,
    }));
    this.rememberActiveFile();
    const active = documentUriForRepository(
      vscode.window.activeTextEditor?.document.uri.toString(),
      this.lastFileUri,
      this.visibleFileUris(),
    );
    const selected = selectRepository(repos, active);
    this.activeRepositoryId = selected?.rootUri ?? this.repositories[0]?.id ?? null;
    const branch = currentScope(selected);
    const next =
      this.repositories.length > 1 && this.activeRepositoryId
        ? scopeKey(branch, branch === UNCLASSIFIED ? undefined : this.activeRepositoryId)
        : branch;
    const changed = next !== this.scope;
    this.scope = next;
    if (changed || !this.published) {
      this.published = true;
      this.emitter.fire(next);
    }
    this.stateEmitter.fire(this.getState());
  }
}

async function readRepository(repo: GitRepository): Promise<GitRepositoryInfo> {
  const id = repo.rootUri.toString();
  const fsPath = repo.rootUri.fsPath;
  const branches = await listLocalBranches(repo);
  return {
    id,
    name: path.basename(fsPath) || fsPath,
    path: fsPath,
    headName: repo.state.HEAD?.name?.trim() || null,
    branches,
  };
}

async function listLocalBranches(repo: GitRepository): Promise<string[]> {
  const names = new Set<string>();
  if (repo.state.HEAD?.name) {
    names.add(repo.state.HEAD.name);
  }
  for (const ref of repo.state.refs ?? []) {
    if (ref.type === GIT_REF_HEAD && ref.name) {
      names.add(ref.name);
    }
  }
  if (repo.getBranches) {
    try {
      const refs = await repo.getBranches({ remote: false });
      for (const ref of refs) {
        if (ref.name) {
          names.add(ref.name);
        }
      }
    } catch {
      // Fall back to HEAD and cached refs when branch listing is unavailable.
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}
