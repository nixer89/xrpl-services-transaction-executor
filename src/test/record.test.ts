import { test } from 'node:test';
import * as assert from 'assert';
import { isValidEscrowRecord, parseEscrowAccount } from '../util/validation';

const ADDRESS:string = "rPEPPER7kfTD9w2To4CQk6UCfuHM9c6GDY";

function record(changes: any): any {
    return Object.assign({ account: ADDRESS, sequence: 12345, testnet: false, finishafter: new Date("2026-01-01T00:00:00Z") }, changes);
}

test('a normal record passes', () => {
    assert.strictEqual(isValidEscrowRecord(record({})), true);
    assert.strictEqual(isValidEscrowRecord(record({ testnet: true })), true);
    //old entries have the sequence as string of digits
    assert.strictEqual(isValidEscrowRecord(record({ sequence: "12345" })), true);
    assert.strictEqual(isValidEscrowRecord(record({ sequence: 4294967295 })), true);
});

test('a record with a query operator or a wrong type fails', () => {
    assert.strictEqual(isValidEscrowRecord(record({ account: { "$exists": true } })), false);
    assert.strictEqual(isValidEscrowRecord(record({ sequence: { "$gt": 0 } })), false);
    assert.strictEqual(isValidEscrowRecord(record({ testnet: "true" })), false);
    assert.strictEqual(isValidEscrowRecord(record({ finishafter: 1000 })), false);
});

test('a record with an invalid value fails', () => {
    assert.strictEqual(isValidEscrowRecord(record({ account: "rNotAnAddress" })), false);
    assert.strictEqual(isValidEscrowRecord(record({ account: undefined })), false);
    assert.strictEqual(isValidEscrowRecord(record({ sequence: 0 })), false);
    assert.strictEqual(isValidEscrowRecord(record({ sequence: 4294967296 })), false);
    assert.strictEqual(isValidEscrowRecord(record({ sequence: 1.5 })), false);
    assert.strictEqual(isValidEscrowRecord(record({ sequence: "12a" })), false);
    assert.strictEqual(isValidEscrowRecord(record({ testnet: null })), false);
    assert.strictEqual(isValidEscrowRecord(record({ finishafter: new Date("no date") })), false);
    assert.strictEqual(isValidEscrowRecord(record({ finishafter: "2026-01-01T00:00:00Z" })), false);
    assert.strictEqual(isValidEscrowRecord(null), false);
});

test('old entries: address with memos', () => {
    assert.strictEqual(isValidEscrowRecord(record({ account: ADDRESS + "|[]" })), true);
    assert.strictEqual(isValidEscrowRecord(record({ account: ADDRESS + '|[{"Memo":{"MemoType":"746578742F706C61696E","MemoData":"48656C6C6F","MemoFormat":"6162"}}]' })), true);

    assert.strictEqual(isValidEscrowRecord(record({ account: ADDRESS + '|{"a":1}' })), false);
    assert.strictEqual(isValidEscrowRecord(record({ account: ADDRESS + "|" })), false);
    assert.strictEqual(isValidEscrowRecord(record({ account: ADDRESS + "|not json" })), false);
    assert.strictEqual(isValidEscrowRecord(record({ account: "rNotAnAddress|[]" })), false);
    //more than 3 memos
    assert.strictEqual(isValidEscrowRecord(record({ account: ADDRESS + '|[{"Memo":{}},{"Memo":{}},{"Memo":{}},{"Memo":{}}]' })), false);
    //not hex, odd length, a number, an unknown field, a field next to 'Memo'
    assert.strictEqual(isValidEscrowRecord(record({ account: ADDRESS + '|[{"Memo":{"MemoData":"xyz1"}}]' })), false);
    assert.strictEqual(isValidEscrowRecord(record({ account: ADDRESS + '|[{"Memo":{"MemoData":"ABC"}}]' })), false);
    assert.strictEqual(isValidEscrowRecord(record({ account: ADDRESS + '|[{"Memo":{"MemoData":12}}]' })), false);
    assert.strictEqual(isValidEscrowRecord(record({ account: ADDRESS + '|[{"Memo":{"Account":"AB"}}]' })), false);
    assert.strictEqual(isValidEscrowRecord(record({ account: ADDRESS + '|[{"Memo":{"MemoData":"AB"},"Fee":"1"}]' })), false);
    assert.strictEqual(isValidEscrowRecord(record({ account: ADDRESS + '|[{"Memo":{"__proto__":{"MemoData":"AB"}}}]' })), false);
});

test('parseEscrowAccount gives the address and the memos', () => {
    assert.deepStrictEqual(parseEscrowAccount(ADDRESS), { address: ADDRESS, memos: null });
    assert.deepStrictEqual(parseEscrowAccount(ADDRESS + "|[]"), { address: ADDRESS, memos: [] });
    assert.deepStrictEqual(parseEscrowAccount(ADDRESS + '|[{"Memo":{"MemoData":"AB"}}]'), { address: ADDRESS, memos: [{ Memo: { MemoData: "AB" } }] });
    assert.strictEqual(parseEscrowAccount(ADDRESS + '|[]|[]'), null);
});
