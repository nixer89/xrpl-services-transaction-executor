import { test } from 'node:test';
import * as assert from 'assert';
import { NodePool, parseNodeList } from '../util/nodes';

const DEFAULTS:string[] = ['wss://one.example', 'wss://two.example:51233'];

test('node list from the setting, defaults when it is not set', () => {
    assert.deepStrictEqual(parseNodeList(undefined, DEFAULTS), DEFAULTS);
    assert.deepStrictEqual(parseNodeList("", DEFAULTS), DEFAULTS);
    assert.deepStrictEqual(parseNodeList("wss://a.example", DEFAULTS), ['wss://a.example']);
    assert.deepStrictEqual(parseNodeList(" wss://a.example , wss://b.example:443/path ", DEFAULTS), ['wss://a.example', 'wss://b.example:443/path']);
});

test('only wss:// addresses, no empty entry, no node twice', () => {
    assert.strictEqual(parseNodeList("ws://a.example", DEFAULTS), null);
    assert.strictEqual(parseNodeList("https://a.example", DEFAULTS), null);
    assert.strictEqual(parseNodeList("wss://a.example,", DEFAULTS), null);
    assert.strictEqual(parseNodeList("wss://a.example,,wss://b.example", DEFAULTS), null);
    assert.strictEqual(parseNodeList("wss://a.example,wss://A.example", DEFAULTS), null);
    assert.strictEqual(parseNodeList("wss://user:pass@a.example", DEFAULTS), null);
    assert.strictEqual(parseNodeList("wss://", DEFAULTS), null);
    assert.strictEqual(parseNodeList("wss://a example", DEFAULTS), null);
});

test('the pool switches to the next node when the current one fails', () => {
    let created:string[] = [];
    let pool = new NodePool<any>("mainnet", ['wss://a.example', 'wss://b.example'], url => { created.push(url); return { url: url }; });

    let first:any = pool.client;
    assert.strictEqual(pool.url, 'wss://a.example');

    assert.strictEqual(pool.switchToNextNode(first), true);
    assert.strictEqual(pool.url, 'wss://b.example');
    assert.notStrictEqual(pool.client, first);

    //a second report for the old connection does not switch again
    assert.strictEqual(pool.switchToNextNode(first), false);
    assert.strictEqual(pool.url, 'wss://b.example');

    //back to the first node, with a new connection
    assert.strictEqual(pool.switchToNextNode(pool.client), true);
    assert.strictEqual(pool.url, 'wss://a.example');
    assert.deepStrictEqual(created, ['wss://a.example', 'wss://b.example', 'wss://a.example']);
});

test('a pool with one node gets a new connection to the same node', () => {
    let pool = new NodePool<any>("testnet", ['wss://a.example'], url => ({ url: url }));
    let first:any = pool.client;

    assert.strictEqual(pool.switchToNextNode(first), true);
    assert.strictEqual(pool.url, 'wss://a.example');
    assert.notStrictEqual(pool.client, first);
});
