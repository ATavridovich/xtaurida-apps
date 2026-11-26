/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import {
	ApiComponentDefinition,
	CatalogSnapshot,
	ComponentCategory,
	ParsedCatalogFile,
	listApiDefinitions,
	parseCatalogFile,
	resolveSnapshot
} from './definitions';
import { ComponentApi } from '../api';

const CATALOG_FILE_NAME = 'components.json';

/**
 * Owns the resolved component catalog and exposes it to the editor and, as
 * `ComponentApi`, to other extensions.
 *
 * The catalog is the bundled `src/components/components.json`.
 *
 * User and workspace catalog files are intentionally not supported.
 */
export class ComponentRegistry implements ComponentApi, vscode.Disposable {
	private readonly disposables: vscode.Disposable[] = [];
	private readonly onDidChangeEmitter = new vscode.EventEmitter<void>();
	private bundled: ParsedCatalogFile | undefined;
	private snapshot: CatalogSnapshot = { categories: [], commonProperties: [], components: [] };

	public readonly onDidChange = this.onDidChangeEmitter.event;

	constructor(
		private readonly extensionUri: vscode.Uri,
		private readonly output: vscode.LogOutputChannel
	) {
		this.disposables.push(this.onDidChangeEmitter);
	}

	/** Loads the bundled catalog. */
	public async initialize(): Promise<void> {
		await this.reload();
	}

	/** Re-reads the bundled catalog and notifies listeners. */
	public async reload(): Promise<void> {
		this.bundled = await this.readBundled(vscode.Uri.joinPath(this.extensionUri, 'src', 'components', CATALOG_FILE_NAME));
		this.rebuild();
	}

	/** The current resolved catalog. */
	public getSnapshot(): CatalogSnapshot {
		return this.snapshot;
	}

	public getComponents(): ApiComponentDefinition[] {
		return listApiDefinitions(this.snapshot);
	}

	public getCategories(): ComponentCategory[] {
		return this.snapshot.categories.map(category => ({ ...category }));
	}

	public dispose(): void {
		for (const disposable of this.disposables) {
			disposable.dispose();
		}
	}

	private async readBundled(uri: vscode.Uri): Promise<ParsedCatalogFile | undefined> {
		let text: string;
		try {
			text = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
		} catch (error) {
			this.output.error(`Cannot read bundled component catalog ${uri.toString()}`, error as Error);
			return undefined;
		}
		try {
			const parsed = parseCatalogFile(JSON.parse(text));
			for (const error of parsed.errors) {
				this.output.warn(`${uri.fsPath}: ${error}`);
			}
			return parsed;
		} catch (error) {
			this.output.warn(`${uri.fsPath}: invalid JSON (${error instanceof Error ? error.message : String(error)})`);
			return undefined;
		}
	}

	private rebuild(): void {
		this.snapshot = resolveSnapshot(this.bundled, []);
		this.onDidChangeEmitter.fire();
	}
}
