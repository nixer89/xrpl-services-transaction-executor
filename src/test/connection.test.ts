import { test } from 'node:test';
import * as assert from 'assert';
import { isConnectionError } from '../util/connection';

function error(name: string, message: string, code?: string): any {
    let err:any = new Error(message);
    err.name = name;

    if(code)
        err.code = code;

    return err;
}

test('connection problems and timeouts', () => {
    assert.strictEqual(isConnectionError(error("NotConnectedError", "websocket was closed")), true);
    assert.strictEqual(isConnectionError(error("DisconnectedError", "closed")), true);
    assert.strictEqual(isConnectionError(error("TimeoutError", "Timeout for request")), true);
    assert.strictEqual(isConnectionError(error("Error", "connect ECONNREFUSED", "ECONNREFUSED")), true);
    assert.strictEqual(isConnectionError(error("Error", "undefined \n Preliminary result: tesSUCCESS.\nFull error details: [DisconnectedError(websocket was closed)]")), true);
});

test('errors from the node are no connection problems', () => {
    assert.strictEqual(isConnectionError(error("RippledError", "tooBusy")), false);
    assert.strictEqual(isConnectionError(error("RippledError", "Transaction failed, temMALFORMED: Malformed transaction.")), false);
    assert.strictEqual(isConnectionError(error("Error", "The latest ledger sequence 105 is greater than the transaction's LastLedgerSequence (100).")), false);
    assert.strictEqual(isConnectionError(new TypeError("Cannot read properties of undefined")), false);
    assert.strictEqual(isConnectionError(null), false);
});
