/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ViewFile, ViewFileSource, readViewFiles } from './viewFiles';

/** Folder, relative to the first workspace folder, that holds custom view files. */
const VIEWS_FOLDER = '.xtform/views';
const RELOAD_DELAY_MS = 150;

/**
 * Keeps the custom view files of the workspace (`.xtform/views/*.js|css`)
 * loaded and announces changes, so open editors can pick up edits without a
 * reload.
 */
export class ViewLoader implements vscode.Disposable {
	private readonly disposables: vscode.Disposable[] = [];
	private readonly onDidChangeEmitter = new vscode.EventEmitter<void>();
	private reloadTimer: ReturnType<typeof setTimeout> | undefined;
	private files: ViewFile[] = [];

	public readonly onDidChange = this.onDidChangeEmitter.event;

	constructor(private readonly output: vscode.LogOutputChannel) {
		this.disposables.push(this.onDidChangeEmitter);
		const folder = vscode.workspace.workspaceFolders?.[0];
		if (folder) {
			const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, `${VIEWS_FOLDER}/**`));
			this.disposables.push(
				watcher,
				watcher.onDidCreate(() => this.scheduleReload()),
				watcher.onDidChange(() => this.scheduleReload()),
				watcher.onDidDelete(() => this.scheduleReload())
			);
		}
		this.disposables.push(
			vscode.workspace.onDidGrantWorkspaceTrust(() => this.scheduleReload()),
			vscode.workspace.onDidChangeWorkspaceFolders(() => this.scheduleReload())
		);
	}

	/** The view files read by the last `reload`. */
	public getFiles(): ViewFile[] {
		return this.files;
	}

	/** Re-reads the views folder and notifies listeners. */
	public async reload(): Promise<void> {
		this.files = await readViewFiles(this.createSource(), vscode.workspace.isTrusted, (file, error) => {
			this.output.warn(`Cannot read custom view file ${file}: ${error instanceof Error ? error.message : String(error)}`);
		});
		if (!vscode.workspace.isTrusted) {
			this.output.info('Custom views are not loaded: the workspace is not trusted (Restricted Mode).');
		} else {
			const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '(no workspace folder)';
			this.output.info(`Custom views: ${this.files.length} file(s) loaded from ${folder}/${VIEWS_FOLDER}`);
		}
		this.onDidChangeEmitter.fire();
	}

	public dispose(): void {
		clearTimeout(this.reloadTimer);
		for (const disposable of this.disposables) {
			disposable.dispose();
		}
	}

	private scheduleReload(): void {
		clearTimeout(this.reloadTimer);
		this.reloadTimer = setTimeout(() => void this.reload(), RELOAD_DELAY_MS);
	}

	private createSource(): ViewFileSource {
		const folder = vscode.workspace.workspaceFolders?.[0];
		const root = folder ? vscode.Uri.joinPath(folder.uri, ...VIEWS_FOLDER.split('/')) : undefined;
		return {
			list: async () => {
				if (!root) {
					return [];
				}
				try {
					const entries = await vscode.workspace.fs.readDirectory(root);
					return entries.filter(([, type]) => type === vscode.FileType.File).map(([name]) => name);
				} catch {
					return [];
				}
			},
			read: async name => new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(root!, name)))
		};
	}
}
