import { test } from 'node:test';
import * as assert from 'assert';
import { DB } from '../db';

const ADDRESS:string = "rPEPPER7kfTD9w2To4CQk6UCfuHM9c6GDY";
const OPERATOR:any = { "$exists": true };

//collection which records every call. The refused calls must never reach it
function dbWithFakeCollection(): { db: DB, calls: any[] } {
    let calls:any[] = [];
    let result = (name: string, args: any[]) => { calls.push({ name: name, args: args }); };

    let collection:any = {
        find: (...args: any[]) => { result("find", args); return { toArray: async () => [], sort: () => ({ toArray: async () => [] }) }; },
        findOne: async (...args: any[]) => { result("findOne", args); return null; },
        findOneAndUpdate: async (...args: any[]) => { result("findOneAndUpdate", args); return null; },
        insertOne: async (...args: any[]) => { result("insertOne", args); return { acknowledged: true, insertedId: "1" }; },
        updateOne: async (...args: any[]) => { result("updateOne", args); return { matchedCount: 1 }; },
        updateMany: async (...args: any[]) => { result("updateMany", args); return { matchedCount: 1 }; },
        deleteMany: async (...args: any[]) => { result("deleteMany", args); return { deletedCount: 1 }; }
    };

    let db:DB = new DB();
    db.escrowFinishCollection = collection;

    return { db: db, calls: calls };
}

const INVALID_KEYS:any[][] = [
    [OPERATOR, 1, false],
    [ADDRESS, OPERATOR, false],
    [ADDRESS, 1, OPERATOR],
    [ADDRESS, { "$gt": 0 }, false],
    [ADDRESS, 1, "true"],
    [ADDRESS, 1, undefined],
    [undefined, 1, false],
    [["a"], 1, false]
];

test('deleteEscrowFinish refuses an object as filter value', async () => {
    for(let key of INVALID_KEYS) {
        let { db, calls } = dbWithFakeCollection();
        assert.strictEqual(await db.deleteEscrowFinish(key[0], key[1], key[2]), false);
        assert.deepStrictEqual(calls, []);
    }
});

test('setFailedAttempts refuses an object as filter value', async () => {
    for(let key of INVALID_KEYS) {
        let { db, calls } = dbWithFakeCollection();
        assert.strictEqual(await db.setFailedAttempts(key[0], key[1], key[2], 1, "tecNO_PERMISSION", true, new Date()), false);
        assert.deepStrictEqual(calls, []);
    }
});

test('setErrorAttempts refuses an object as filter value', async () => {
    for(let key of INVALID_KEYS) {
        let { db, calls } = dbWithFakeCollection();
        assert.strictEqual(await db.setErrorAttempts(key[0], key[1], key[2], 1, "tooBusy", true, new Date()), false);
        assert.deepStrictEqual(calls, []);
    }
});

test('saveEscrow refuses an object as filter value', async () => {
    for(let key of INVALID_KEYS) {
        let { db, calls } = dbWithFakeCollection();
        assert.strictEqual(await db.saveEscrow({ account: key[0], sequence: key[1], testnet: key[2], finishafter: new Date() }), null);
        assert.deepStrictEqual(calls, []);
    }
});

test('escrowExists refuses an object as filter value', async () => {
    for(let key of INVALID_KEYS) {
        let { db, calls } = dbWithFakeCollection();
        assert.strictEqual(await db.escrowExists({ account: key[0], sequence: key[1], testnet: key[2], finishafter: null }), false);
        assert.deepStrictEqual(calls, []);
    }
});

test('getEscrowFinishByAccount refuses an object as filter value', async () => {
    let { db, calls } = dbWithFakeCollection();
    assert.strictEqual(await db.getEscrowFinishByAccount(OPERATOR, false), null);
    assert.strictEqual(await db.getEscrowFinishByAccount(ADDRESS, OPERATOR), null);
    assert.deepStrictEqual(calls, []);
});

test('valid values reach the database as plain filter', async () => {
    let { db, calls } = dbWithFakeCollection();
    assert.strictEqual(await db.deleteEscrowFinish(ADDRESS, 5, true), true);
    //old entries have the sequence as string of digits
    assert.strictEqual(await db.setFailedAttempts(ADDRESS + "|[]", "5" as any, false, 1, "tecNO_PERMISSION", false, new Date()), true);

    assert.deepStrictEqual(calls[0], { name: "deleteMany", args: [{ account: ADDRESS, sequence: 5, testnet: true }] });
    assert.deepStrictEqual(calls[1].args[0], { account: ADDRESS + "|[]", sequence: "5", testnet: false });
});

test('saveEscrow: one upsert, a parked job is put back, an existing job is left as it is', async () => {
    let finishafter:Date = new Date("2026-01-01T00:00:00Z");

    //new job: the upsert inserts it
    let created = dbWithFakeCollection();
    assert.deepStrictEqual(await created.db.saveEscrow({ account: ADDRESS, sequence: 5, testnet: false, finishafter: finishafter }), { success: true });
    assert.deepStrictEqual(created.calls, [{ name: "findOneAndUpdate", args: [{ account: ADDRESS, sequence: 5, testnet: false }, { $setOnInsert: { finishafter: finishafter } }, { upsert: true, returnDocument: 'before' }] }]);

    //parked job: put back into the execution
    let parked = dbWithFakeCollection();
    (parked.db.escrowFinishCollection as any).findOneAndUpdate = async () => ({ account: ADDRESS, sequence: 5, testnet: false, parked: true });
    assert.deepStrictEqual(await parked.db.saveEscrow({ account: ADDRESS, sequence: 5, testnet: false, finishafter: finishafter }), { success: true });
    assert.deepStrictEqual(parked.calls, [{ name: "updateMany", args: [{ account: ADDRESS, sequence: 5, testnet: false }, { $unset: { parked: "", parkedAt: "", failedAttempts: "", lastResult: "", errorAttempts: "", lastError: "", lastAttemptAt: "" } }] }]);

    //existing job: nothing else happens
    let existing = dbWithFakeCollection();
    (existing.db.escrowFinishCollection as any).findOneAndUpdate = async () => ({ account: ADDRESS, sequence: 5, testnet: false, failedAttempts: 3 });
    assert.deepStrictEqual(await existing.db.saveEscrow({ account: ADDRESS, sequence: 5, testnet: false, finishafter: finishafter }), { success: true });
    assert.deepStrictEqual(existing.calls, []);
});
