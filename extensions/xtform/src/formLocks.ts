/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Something that gives a lock or a subscription back; structurally a `vscode.Disposable`. */
export interface Releasable {
	dispose(): void;
}

/** What the holder of a lock can ask for. */
export interface LockOptions {
	/** The head of the panel over the form: what is running. */
	title?: string;
	/** With it the panel has a Cancel button. */
	onCancel?: () => void;
}

/** A lock: disposing it gives the form back; `update` tells where the work is ('' clears the line). */
export interface Lock extends Releasable {
	update(status: string): void;
}

/** What the panel over a locked form shows. */
export interface LockState {
	reason: string;
	title: string;
	status: string;
	/** 'no': the holder gave no way to cancel; 'asked': Cancel was pressed and the work has not ended yet. */
	cancel: 'no' | 'yes' | 'asked';
}

interface Hold {
	reason: string;
	options: LockOptions;
	status: string;
	cancelled: boolean;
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
	private readonly holds = new Map<string, Hold[]>();
	private readonly listeners = new Set<(key: string) => void>();
	private readonly statusListeners = new Set<(key: string) => void>();

	/** Closes the form to editing until the returned object is disposed (more than once is harmless). */
	lock(key: string, reason: string, options: LockOptions = {}): Lock {
		const hold: Hold = { reason, options, status: '', cancelled: false };
		const list = this.holds.get(key) ?? [];
		list.push(hold);
		this.holds.set(key, list);
		this.changed(key);
		return {
			update: (status: string) => {
				if (hold.status === status || !this.holds.get(key)?.includes(hold)) { return; }
				hold.status = status;
				this.statusChanged(key);
			},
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

	/** The panel of the form (the first holder's), or undefined when it is open. */
	state(key: string): LockState | undefined {
		const hold = this.holds.get(key)?.[0];
		if (!hold) { return undefined; }
		const cancel = !hold.options.onCancel ? 'no' : hold.cancelled ? 'asked' : 'yes';
		return { reason: hold.reason, title: hold.options.title ?? '', status: hold.status, cancel };
	}

	/** The Cancel button: asks the first holder to stop, once. The form stays closed until it lets go. */
	cancel(key: string): void {
		const hold = this.holds.get(key)?.[0];
		if (!hold?.options.onCancel || hold.cancelled) { return; }
		hold.cancelled = true;
		this.statusChanged(key);
		hold.options.onCancel();
	}

	/** Called when only the panel of a locked form changes: the form itself need not be drawn again. */
	onDidChangeStatus(listener: (key: string) => void): Releasable {
		this.statusListeners.add(listener);
		return { dispose: () => { this.statusListeners.delete(listener); } };
	}

	/** Called with the key of a form whenever it is closed or opened. */
	onDidChange(listener: (key: string) => void): Releasable {
		this.listeners.add(listener);
		return { dispose: () => { this.listeners.delete(listener); } };
	}

	private statusChanged(key: string): void {
		for (const listener of [...this.statusListeners]) { listener(key); }
	}

	private changed(key: string): void {
		for (const listener of [...this.listeners]) { listener(key); }
	}
}
