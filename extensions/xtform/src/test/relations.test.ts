/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AsmRelationLookup, findAsmDb } from '../asmLookup';
import { openAsmDatabase } from '../asmSqlite';
import { RelationLookup, collectRelations, parseRelations, resolveRelations } from '../relations';
import { relationsMenuHtml } from '../../webview-src/relations';

suite('Relations', () => {
  test('parseRelations keeps entries with a string `to`; non-arrays give none', () => {
    assert.deepStrictEqual(
      [
        parseRelations([{ to: 'a', type: 'appliesTo' }, { to: 'b' }, { type: 'x' }, { to: 3 }, null, 'c']),
        parseRelations(undefined),
        parseRelations({ to: 'a' })
      ],
      [[{ to: 'a', type: 'appliesTo' }, { to: 'b', type: '' }], [], []]
    );
  });

  test('collectRelations gathers the root and nested items, leaving out items without relations', () => {
    assert.deepStrictEqual(
      collectRelations({
        uuid: 'root',
        relations: [{ to: 'x', type: 't' }],
        items: [
          { uuid: 's', items: [{ uuid: 'f', relations: [{ to: 'y', type: 'u' }] }] },
          { uuid: 'g', relations: [] }
        ]
      }),
      { root: [{ to: 'x', type: 't' }], f: [{ to: 'y', type: 'u' }] }
    );
  });

  test('resolveRelations pairs each relation with its target or undefined', () => {
    const lookup: RelationLookup = { find: uuid => uuid === 'a' ? { kind: 'file', path: '/p', label: 'p' } : undefined };
    assert.deepStrictEqual(resolveRelations([{ to: 'a', type: 't' }, { to: 'z', type: 't' }], lookup), [
      { to: 'a', type: 't', target: { kind: 'file', path: '/p', label: 'p' } },
      { to: 'z', type: 't', target: undefined }
    ]);
  });

  test('relationsMenuHtml disables unresolved entries and explains a missing database', () => {
    const html = relationsMenuHtml([{ type: 'appliesTo', to: 'a', kind: 'xtform', label: 'Form <1>' }, { type: '', to: 'b' }], true);
    assert.deepStrictEqual(
      [
        html.includes('Form &lt;1&gt;') && html.includes('data-to="a"') && !html.includes('data-to="a" disabled'),
        html.includes('data-to="b" disabled') && html.includes('>related<'),
        relationsMenuHtml([], false).includes('not found')
      ],
      [true, true, true]
    );
  });
});

suite('ASM lookup', () => {
  test('findAsmDb returns the nearest .xtaurida/asm.db above the start folder', () => {
    const existing = new Set([path.join('/p', '.xtaurida', 'asm.db')]);
    const exists = (file: string) => existing.has(file);
    assert.deepStrictEqual(
      [findAsmDb(path.join('/p', 'a', 'b'), exists), findAsmDb(path.join('/q', 'a'), exists)],
      [path.join('/p', '.xtaurida', 'asm.db'), undefined]
    );
  });

  suite('against a real SQLite file', () => {
    let dir: string;
    let lookup: AsmRelationLookup;
    const errors: unknown[] = [];

    setup(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtform-asm-'));
      const asmDir = path.join(dir, '.xtaurida');
      fs.mkdirSync(asmDir);
      const dbFile = path.join(asmDir, 'asm.db');
      const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
      const db = new DatabaseSync(dbFile);
      db.exec(`
        CREATE TABLE file (id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, type TEXT NOT NULL, meta JSON);
        CREATE TABLE element (id INTEGER PRIMARY KEY, file_id INTEGER NOT NULL, type TEXT, name TEXT, parent_uuid TEXT, meta JSON);
        INSERT INTO file VALUES (1, '../forms/a.xtform', 'xtform', '{"uuid":"form-a","title":"Form A"}');
        INSERT INTO file VALUES (2, '../src/app.py', 'source', NULL);
        INSERT INTO element VALUES (1, 1, NULL, 'form-a', NULL, '{"title":"Form A"}');
        INSERT INTO element VALUES (2, 1, 'TextInput', 'f-1', 'form-a', '{"label":"Name"}');
        INSERT INTO element VALUES (3, 1, 'Select', 'r-1:c-3', 'form-a', '{"label":"Cell"}');
        INSERT INTO element VALUES (4, 2, 'class', 'uuid-class', NULL, '{}');
      `);
      db.close();
      errors.length = 0;
      lookup = new AsmRelationLookup(dbFile, openAsmDatabase, error => errors.push(error));
    });

    teardown(() => fs.rmSync(dir, { recursive: true, force: true }));

    test('resolves components, forms, files and unknown identifiers', () => {
      const form = path.join(dir, 'forms', 'a.xtform');
      assert.deepStrictEqual(
        ['f-1', 'r-1:c-3', 'form-a', 'uuid-class', 'nope'].map(uuid => lookup.find(uuid)),
        [
          { kind: 'xtform', path: form, label: 'Name (a.xtform)', componentUuid: 'f-1' },
          { kind: 'xtform', path: form, label: 'Cell (a.xtform)', componentUuid: 'c-3' },
          { kind: 'xtform', path: form, label: 'Form A' },
          { kind: 'file', path: path.join(dir, 'src', 'app.py'), label: 'app.py' },
          undefined
        ]
      );
    });

    test('a missing database is reported once per lookup and resolves nothing', () => {
      const broken = new AsmRelationLookup(path.join(dir, 'missing.db'), openAsmDatabase, error => errors.push(error));
      assert.deepStrictEqual([broken.find('x'), errors.length], [undefined, 1]);
    });
  });
});
