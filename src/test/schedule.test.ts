import { test } from 'node:test';
import * as assert from 'assert';
import { isAttemptDue, selectJobsForRun, RunSelectionSettings } from '../util/schedule';
import { EscrowFinishDb } from '../util/types';

const SETTINGS:RunSelectionSettings = { failedAttemptsAtEveryRun: 3, retryIntervalMs: 60 * 60 * 1000, maxTestnetJobs: 10 };
const RUN_START:Date = new Date("2026-12-11T12:00:00.004Z");

function job(sequence: number, testnet: boolean, failedAttempts?: number, lastAttemptAt?: Date): EscrowFinishDb {
    return { account: "rPEPPER7kfTD9w2To4CQk6UCfuHM9c6GDY", sequence: sequence, testnet: testnet, finishafter: new Date("2026-01-01T00:00:00Z"), failedAttempts: failedAttempts, lastAttemptAt: lastAttemptAt };
}

function minutesBefore(minutes: number): Date {
    return new Date(Date.parse("2026-12-11T12:00:00.000Z") - minutes * 60 * 1000);
}

test('the first 3 failed attempts are made at every run', () => {
    assert.strictEqual(isAttemptDue(job(1, false), RUN_START, SETTINGS), true);
    assert.strictEqual(isAttemptDue(job(1, false, 1, minutesBefore(5)), RUN_START, SETTINGS), true);
    assert.strictEqual(isAttemptDue(job(1, false, 2, minutesBefore(5)), RUN_START, SETTINGS), true);
});

test('after 3 failed attempts one attempt per hour', () => {
    assert.strictEqual(isAttemptDue(job(1, false, 3, minutesBefore(5)), RUN_START, SETTINGS), false);
    assert.strictEqual(isAttemptDue(job(1, false, 3, minutesBefore(55)), RUN_START, SETTINGS), false);
    //the run one hour later starts a few milliseconds earlier or later: still due
    assert.strictEqual(isAttemptDue(job(1, false, 3, new Date("2026-12-11T11:00:00.009Z")), RUN_START, SETTINGS), true);
    assert.strictEqual(isAttemptDue(job(1, false, 10, minutesBefore(60)), RUN_START, SETTINGS), true);
    //no time of the last attempt: due
    assert.strictEqual(isAttemptDue(job(1, false, 5), RUN_START, SETTINGS), true);
});

test('all due mainnet jobs first, then at most 10 testnet jobs', () => {
    let escrows:EscrowFinishDb[] = [];

    for(let i = 1; i <= 15; i++)
        escrows.push(job(100 + i, true));

    escrows.push(job(1, false));
    escrows.push(job(2, false, 3, minutesBefore(5))); //waits for its next hourly attempt
    escrows.push(job(3, false, 1, minutesBefore(5)));

    let selected:EscrowFinishDb[] = selectJobsForRun(escrows, RUN_START, SETTINGS);

    assert.deepStrictEqual(selected.slice(0, 2).map(escrow => escrow.sequence), [1, 3]);
    assert.strictEqual(selected.length, 12);
    assert.ok(selected.slice(2).every(escrow => escrow.testnet));
});

test('testnet jobs which were not tried for the longest time come first', () => {
    let escrows:EscrowFinishDb[] = [
        job(1, true, 1, minutesBefore(5)),
        job(2, true),
        job(3, true, 1, minutesBefore(10))
    ];

    let selected:EscrowFinishDb[] = selectJobsForRun(escrows, RUN_START, { failedAttemptsAtEveryRun: 3, retryIntervalMs: 60 * 60 * 1000, maxTestnetJobs: 2 });

    assert.deepStrictEqual(selected.map(escrow => escrow.sequence), [2, 3]);
});
