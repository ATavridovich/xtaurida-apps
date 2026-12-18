/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Something that gives a lock or a subscription back; structurally a `vscode.Disposable`. */
export interface Releasable {
	dispose(): void;
}

/** The key of a form: its file path, compared without case on Windows. */
export function lockKey(fsPath: string): string {
	return process.platform === 'win32' ? fsPath.toLowerCase() : fsPath;
}

/**
 * The forms that other extensions have closed to editing (`FormApi.lockForm`), by `lockKey`.
 * A form can be held by several callers; it is open again when the last one lets go. No VS Code
 * dependency, so it is tested as it is.
 */
export class FormLocks {
	private readonly holds = new Map<string, Array<{ reason: string }>>();
	private readonly listeners = new Set<(key: string) => void>();

	/** Closes the form to editing until the returned object is disposed (more than once is harmless). */
	lock(key: string, reason: string): Releasable {
		const hold = { reason };
		const list = this.holds.get(key) ?? [];
		list.push(hold);
		this.holds.set(key, list);
		this.changed(key);
		return {
			dispose: () => {
				const current = this.holds.get(key);
				const at = current?.indexOf(hold) ?? -1;
				if (!current || at < 0) { return; }
				current.splice(at, 1);
				if (current.length === 0) { this.holds.delete(key); }
				this.changed(key);
			}
		};
	}

	/** Why the form is closed (the first holder's reason), or undefined when it is open. */
	reason(key: string): string | undefined {
		return this.holds.get(key)?.[0]?.reason;
	}

	/** Called with the key of a form whenever it is closed or opened. */
	onDidChange(listener: (key: string) => void): Releasable {
		this.listeners.add(listener);
		return { dispose: () => { this.listeners.delete(listener); } };
	}

	private changed(key: string): void {
		for (const listener of [...this.listeners]) { listener(key); }
	}
}
