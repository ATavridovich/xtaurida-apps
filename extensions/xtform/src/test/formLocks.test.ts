/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import { FormLocks, lockKey } from '../formLocks';

suite('FormLocks', () => {
  test('a form is closed while it is held and open again after', () => {
    const locks = new FormLocks();
    const hold = locks.lock('a', 'Elaborate is running');
    assert.strictEqual(locks.reason('a'), 'Elaborate is running');
    assert.strictEqual(locks.reason('b'), undefined);
    hold.dispose();
    assert.strictEqual(locks.reason('a'), undefined);
  });

  test('several holders: open only when the last one lets go, and letting go twice changes nothing', () => {
    const locks = new FormLocks();
    const first = locks.lock('a', 'one');
    const second = locks.lock('a', 'two');
    first.dispose();
    first.dispose();
    assert.strictEqual(locks.reason('a'), 'two');
    second.dispose();
    assert.strictEqual(locks.reason('a'), undefined);
  });

  test('listeners hear of the form that was closed or opened, until they unsubscribe', () => {
    const locks = new FormLocks();
    const heard: string[] = [];
    const subscription = locks.onDidChange(key => heard.push(key));
    const hold = locks.lock('a', 'x');
    hold.dispose();
    subscription.dispose();
    locks.lock('b', 'y');
    assert.deepStrictEqual(heard, ['a', 'a']);
  });

  test('the key ignores case on Windows only', () => {
    assert.strictEqual(lockKey('C:\\W\\Shop.xtform'), process.platform === 'win32' ? 'c:\\w\\shop.xtform' : 'C:\\W\\Shop.xtform');
  });
});

suite('FormLocks: the panel', () => {
	test('shows the status and cancels once', () => {
		const locks = new FormLocks();
		let cancelled = 0;
		let told = 0;
		locks.onDidChangeStatus(() => told++);
		const lock = locks.lock('a', 'working', { title: 'Elaborate', onCancel: () => cancelled++ });
		lock.update('receiving');
		assert.deepStrictEqual(locks.state('a'), { reason: 'working', title: 'Elaborate', status: 'receiving', cancel: 'yes' });
		locks.cancel('a');
		locks.cancel('a');
		assert.strictEqual(cancelled, 1);
		assert.strictEqual(locks.state('a')?.cancel, 'asked');
		assert.strictEqual(told, 2);
		lock.dispose();
		lock.update('late');
		assert.strictEqual(locks.state('a'), undefined);
		assert.strictEqual(told, 2);
	});

	test('has no Cancel without onCancel', () => {
		const locks = new FormLocks();
		locks.lock('a', 'working');
		assert.strictEqual(locks.state('a')?.cancel, 'no');
	});
});
