/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as path from 'path';
import type { RelationLookup, RelationTarget } from './relations';

const ASM_RELATIVE_PATH = path.join('.xtaurida', 'asm.db');

/**
 * Looks for `.xtaurida/asm.db` in `startDir` and each of its parents, nearest
 * first; `exists` is injected so that the search can be tested.
 */
export function findAsmDb(startDir: string, exists: (file: string) => boolean): string | undefined {
	let dir = startDir;
	for (;;) {
		const candidate = path.join(dir, ASM_RELATIVE_PATH);
		if (exists(candidate)) {
			return candidate;
		}
		const parent = path.dirname(dir);
		if (parent === dir) {
			return undefined;
		}
		dir = parent;
	}
}

/** The part of the `node:sqlite` API used here. */
export interface AsmDatabase {
	prepare(sql: string): { get(...params: string[]): Record<string, unknown> | undefined };
	close(): void;
}

/** Opens the database read-only. */
export type AsmDatabaseOpener = (file: string) => AsmDatabase;

interface AsmRow {
	name?: string;
	parent_uuid?: string | null;
	emeta?: string | null;
	path: string;
	ftype: string;
	fmeta?: string | null;
}

const ELEMENT_QUERY = `
	SELECT e.name AS name, e.parent_uuid AS parent_uuid, e.meta AS emeta,
	       f.path AS path, f.type AS ftype, f.meta AS fmeta
	FROM element e JOIN file f ON f.id = e.file_id
	WHERE e.name = ? LIMIT 1`;

const FILE_QUERY = `
	SELECT path, type AS ftype, meta AS fmeta
	FROM file WHERE json_extract(meta, '$.uuid') = ? LIMIT 1`;

function readJson(text: string | null | undefined): Record<string, unknown> {
	try {
		const parsed: unknown = text ? JSON.parse(text) : undefined;
		return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : {};
	} catch {
		return {};
	}
}

function pickLabel(meta: Record<string, unknown>, fallback: string): string {
	for (const key of ['label', 'title']) {
		const value = meta[key];
		if (typeof value === 'string' && value.length > 0) {
			return value;
		}
	}
	return fallback;
}

/**
 * Turns a database row into a target. File paths in the database are
 * relative to the `.xtaurida` folder that holds `asm.db`.
 */
function toTarget(row: AsmRow, asmDir: string, isElement: boolean): RelationTarget {
	const absolute = path.resolve(asmDir, row.path);
	const isForm = row.ftype === 'xtform' || row.ftype === 'interaction';
	const baseName = path.basename(absolute);
	if (!isForm) {
		return { kind: 'file', path: absolute, label: baseName };
	}
	if (!isElement) {
		return { kind: 'xtform', path: absolute, label: pickLabel(readJson(row.fmeta), baseName) };
	}
	// The root element of a form has no parent: the target is the whole form.
	const label = pickLabel(readJson(row.emeta), row.name ?? baseName);
	if (!row.parent_uuid) {
		return { kind: 'xtform', path: absolute, label: pickLabel(readJson(row.fmeta), label) };
	}
	// Table cells are identified as `<row uuid>:<column uuid>`; the column is what exists on screen.
	const componentUuid = (row.name ?? '').split(':').pop() || undefined;
	return { kind: 'xtform', path: absolute, label: `${label} (${baseName})`, componentUuid };
}

/**
 * Resolves relation targets through the ASM database (`.xtaurida/asm.db`):
 * an element whose `name` equals the identifier, or else a file whose
 * `meta.uuid` does. The database is opened read-only for each lookup, so
 * changes made by other tools are always seen.
 */
export class AsmRelationLookup implements RelationLookup {
	constructor(
		private readonly dbFile: string,
		private readonly open: AsmDatabaseOpener,
		private readonly onError: (error: unknown) => void = () => { }
	) { }

	public find(uuid: string): RelationTarget | undefined {
		let db: AsmDatabase | undefined;
		try {
			db = this.open(this.dbFile);
			const asmDir = path.dirname(this.dbFile);
			const element = db.prepare(ELEMENT_QUERY).get(uuid) as AsmRow | undefined;
			if (element) {
				return toTarget(element, asmDir, true);
			}
			const file = db.prepare(FILE_QUERY).get(uuid) as AsmRow | undefined;
			return file ? toTarget(file, asmDir, false) : undefined;
		} catch (error) {
			this.onError(error);
			return undefined;
		} finally {
			db?.close();
		}
	}
}
