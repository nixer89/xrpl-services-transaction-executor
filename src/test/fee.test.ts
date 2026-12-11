import { test } from 'node:test';
import * as assert from 'assert';
import { isFeeWithinLimit } from '../util/fee';

const LIMIT:number = 100000;

test('fee within the limit is accepted', () => {
    assert.strictEqual(isFeeWithinLimit("12", LIMIT), true);
    assert.strictEqual(isFeeWithinLimit("100000", LIMIT), true);
});

test('fee above the limit or not a string of digits is refused', () => {
    assert.strictEqual(isFeeWithinLimit("100001", LIMIT), false);
    assert.strictEqual(isFeeWithinLimit("-1", LIMIT), false);
    assert.strictEqual(isFeeWithinLimit("1e9", LIMIT), false);
    assert.strictEqual(isFeeWithinLimit("", LIMIT), false);
    assert.strictEqual(isFeeWithinLimit(12, LIMIT), false);
    assert.strictEqual(isFeeWithinLimit(undefined, LIMIT), false);
    assert.strictEqual(isFeeWithinLimit(null, LIMIT), false);
    assert.strictEqual(isFeeWithinLimit(" 12", LIMIT), false);
    assert.strictEqual(isFeeWithinLimit("12.5", LIMIT), false);
    assert.strictEqual(isFeeWithinLimit("9999999999999999999999", LIMIT), false);
});

test('an invalid limit refuses every fee', () => {
    assert.strictEqual(isFeeWithinLimit("12", NaN), false);
    assert.strictEqual(isFeeWithinLimit("12", 0), false);
});
