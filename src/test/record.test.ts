import { test } from 'node:test';
import * as assert from 'assert';
import { isValidEscrowRecord } from '../util/validation';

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
    //only a plain address: there are no entries with memos on this network
    assert.strictEqual(isValidEscrowRecord(record({ account: ADDRESS + "|[]" })), false);
    assert.strictEqual(isValidEscrowRecord(record({ sequence: 0 })), false);
    assert.strictEqual(isValidEscrowRecord(record({ sequence: 4294967296 })), false);
    assert.strictEqual(isValidEscrowRecord(record({ sequence: 1.5 })), false);
    assert.strictEqual(isValidEscrowRecord(record({ sequence: "12a" })), false);
    assert.strictEqual(isValidEscrowRecord(record({ testnet: null })), false);
    assert.strictEqual(isValidEscrowRecord(record({ finishafter: new Date("no date") })), false);
    assert.strictEqual(isValidEscrowRecord(record({ finishafter: "2026-01-01T00:00:00Z" })), false);
    assert.strictEqual(isValidEscrowRecord(null), false);
});
