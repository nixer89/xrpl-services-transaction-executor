export interface EscrowFinishDb {
    account: string,
    sequence: number,
    finishafter: Date,
    testnet: boolean,

    //the following fields are only written by the executor, never through the api

    //number of execution runs which ended with a failed transaction result
    failedAttempts?: number,
    //transaction result of the last failed attempt
    lastResult?: string,
    //number of execution runs which ended with an error from the node, without a validated transaction result
    errorAttempts?: number,
    //error message of the last of these attempts
    lastError?: string,
    //start of the run with the last counted attempt. Decides when the next attempt is due
    lastAttemptAt?: Date,
    //a parked job stays in the database but is not executed anymore
    parked?: boolean,
    parkedAt?: Date
}
