import type * as vscode from 'vscode';

export interface GitExtensionApi {
  enabled: boolean;
  onDidChangeEnablement: vscode.Event<boolean>;
  getAPI(version: 1): GitApi;
}

export interface GitApi {
  repositories: GitRepository[];
  onDidOpenRepository: vscode.Event<GitRepository>;
  onDidCloseRepository: vscode.Event<GitRepository>;
}

export interface GitRepository {
  rootUri: vscode.Uri;
  state: GitRepositoryState;
  getBranches?(query: { remote?: boolean }): Promise<GitRef[]>;
}

export interface GitRepositoryState {
  HEAD: { name?: string } | undefined;
  refs?: GitRef[];
  onDidChange: vscode.Event<void>;
}

export interface GitRef {
  type: number;
  name?: string;
}

export const GIT_REF_HEAD = 0;
