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
    //a parked job stays in the database but is not executed anymore
    parked?: boolean,
    parkedAt?: Date
}
