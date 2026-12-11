import { EscrowFinishDb } from './types';

//which of the due release jobs are executed in this run

export interface RunSelectionSettings {
    //a job is tried at every run until it has this number of failed attempts
    failedAttemptsAtEveryRun: number,
    //after that, one attempt per interval
    retryIntervalMs: number,
    //at most this number of testnet jobs per run. Mainnet jobs have no limit
    maxTestnetJobs: number
}

//the runs start every 5 minutes, a few milliseconds earlier or later. Such a difference must not delay a job by one more run
const RUN_START_TOLERANCE_MS:number = 60 * 1000;

//true when the job has to be tried in the run which started at 'runStart'
export function isAttemptDue(escrow: EscrowFinishDb, runStart: Date, settings: RunSelectionSettings): boolean {
    let failedAttempts:number = Number.isInteger(escrow.failedAttempts) && escrow.failedAttempts > 0 ? escrow.failedAttempts : 0;

    if(failedAttempts < settings.failedAttemptsAtEveryRun)
        return true;

    let lastAttemptAt:Date = escrow.lastAttemptAt;

    //no time of the last attempt (e.g. stored before this field existed): due now
    if(!(lastAttemptAt instanceof Date) || isNaN(lastAttemptAt.getTime()))
        return true;

    return runStart.getTime() - lastAttemptAt.getTime() >= settings.retryIntervalMs - RUN_START_TOLERANCE_MS;
}

//all due mainnet jobs (in the given order) first, then at most 'maxTestnetJobs' due testnet jobs.
//testnet jobs which were not tried for the longest time come first, so all of them get their turn
export function selectJobsForRun(escrows: EscrowFinishDb[], runStart: Date, settings: RunSelectionSettings): EscrowFinishDb[] {
    let mainnetJobs:EscrowFinishDb[] = escrows.filter(escrow => !escrow.testnet && isAttemptDue(escrow, runStart, settings));

    let testnetJobs:EscrowFinishDb[] = escrows
        .filter(escrow => escrow.testnet && isAttemptDue(escrow, runStart, settings))
        .sort((a, b) => lastAttemptTime(a) - lastAttemptTime(b))
        .slice(0, Math.max(0, settings.maxTestnetJobs));

    return mainnetJobs.concat(testnetJobs);
}

//time of the last attempt, 0 when there was none
function lastAttemptTime(escrow: EscrowFinishDb): number {
    return escrow.lastAttemptAt instanceof Date && !isNaN(escrow.lastAttemptAt.getTime()) ? escrow.lastAttemptAt.getTime() : 0;
}
