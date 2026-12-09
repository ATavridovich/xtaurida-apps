/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** One custom view source file (`.js` or `.css`) sent to the webview. */
export interface ViewFile {
	/** Name relative to the views folder; identifies the file across reloads. */
	file: string;
	/** Text of the file. */
	content: string;
}

/** Where view files come from; implemented over the workspace file system and by tests. */
export interface ViewFileSource {
	/** Names of the entries in the views folder; empty if the folder does not exist. */
	list(): Promise<string[]>;
	/** Text of one entry. */
	read(name: string): Promise<string>;
}

/** Keeps only `.js` and `.css` files and orders them so that scripts load in a stable order. */
export function selectViewFiles(names: readonly string[]): string[] {
	return names.filter(name => /\.(js|css)$/i.test(name)).sort();
}

/**
 * Reads all view files. Nothing is read when the workspace is not trusted:
 * view scripts run inside the webview and come from the repository. A file
 * that cannot be read is reported through `onError` and skipped.
 */
export async function readViewFiles(
	source: ViewFileSource,
	trusted: boolean,
	onError: (file: string, error: unknown) => void
): Promise<ViewFile[]> {
	if (!trusted) {
		return [];
	}
	const files: ViewFile[] = [];
	for (const file of selectViewFiles(await source.list())) {
		try {
			files.push({ file, content: await source.read(file) });
		} catch (error) {
			onError(file, error);
		}
	}
	return files;
}
