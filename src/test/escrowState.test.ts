import { test } from 'node:test';
import * as assert from 'assert';
import { EscrowState, getEscrowState } from '../util/escrowState';
import { NodePool } from '../util/nodes';

const OWNER:string = "rPEPPER7kfTD9w2To4CQk6UCfuHM9c6GDY";

function nodeError(error: string): any {
    let err:any = new Error(error);
    err.data = { error: error, status: 'error' };
    return err;
}

function client(answer: () => any): any {
    let requests:any[] = [];
    return { requests: requests, request: async (request: any) => { requests.push(request); return answer(); } };
}

test('the escrow is on the validated ledger', async () => {
    let node:any = client(() => ({ result: { validated: true, node: { LedgerEntryType: 'Escrow', Account: OWNER } } }));

    assert.strictEqual(await getEscrowState(node, OWNER, 5, 'validated'), EscrowState.EXISTS);
    assert.deepStrictEqual(node.requests, [{ command: 'ledger_entry', escrow: { owner: OWNER, seq: 5 }, ledger_index: 'validated' }]);
});

test('the escrow is not on the ledger anymore', async () => {
    assert.strictEqual(await getEscrowState(client(() => { throw nodeError('entryNotFound'); }), OWNER, 5, 123), EscrowState.GONE);
});

test('every other answer is an error', async () => {
    await assert.rejects(getEscrowState(client(() => { throw nodeError('lgrNotFound'); }), OWNER, 5, 123));
    await assert.rejects(getEscrowState(client(() => { throw new Error('websocket was closed'); }), OWNER, 5, 'validated'));
    await assert.rejects(getEscrowState(client(() => ({ result: { validated: false, node: { LedgerEntryType: 'Escrow', Account: OWNER } } })), OWNER, 5, 123));
    await assert.rejects(getEscrowState(client(() => ({ result: { validated: true, node: { LedgerEntryType: 'Offer', Account: OWNER } } })), OWNER, 5, 'validated'));
    await assert.rejects(getEscrowState(client(() => ({ result: { validated: true, node: { LedgerEntryType: 'Escrow', Account: 'rOther' } } })), OWNER, 5, 'validated'));
    await assert.rejects(getEscrowState(client(() => null), OWNER, 5, 'validated'));
});

test('the confirmation node is the next node of the list', () => {
    let pool = new NodePool<any>("mainnet", ['wss://a.example', 'wss://b.example', 'wss://c.example'], url => ({ url: url }));
    assert.strictEqual(pool.confirmationUrl, 'wss://b.example');

    pool.switchToNextNode(pool.client);
    assert.strictEqual(pool.confirmationUrl, 'wss://c.example');

    pool.switchToNextNode(pool.client);
    assert.strictEqual(pool.confirmationUrl, 'wss://a.example');

    let single = new NodePool<any>("testnet", ['wss://a.example'], url => ({ url: url }));
    assert.strictEqual(single.confirmationUrl, 'wss://a.example');
});
