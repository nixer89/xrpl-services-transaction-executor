//what happens with a release job after an EscrowFinish was submitted
export enum EscrowFinishOutcome {
    DONE = 'DONE',       //escrow is finished, or it can never be finished by this service -> the job is removed
    FAILED = 'FAILED',   //a validated transaction with a failure code -> counts as failed attempt
    UNKNOWN = 'UNKNOWN'  //no validated transaction result (connection problem, not included in a ledger, ...) -> tried again, is not counted
}

//result code (e.g. 'tesSUCCESS', 'tecNO_TARGET') of a validated transaction, taken from the response of client.submitAndWait().
//returns null when the response is not a validated transaction with readable metadata
export function getValidatedTransactionResult(response: any): string {
    if(response && response.result && response.result.validated === true && response.result.meta && typeof(response.result.meta) === 'object' && typeof(response.result.meta.TransactionResult) === 'string')
        return response.result.meta.TransactionResult;
    else
        return null;
}

export function classifyEscrowFinishResult(transactionResult: string): EscrowFinishOutcome {
    if("tesSUCCESS" === transactionResult)
        return EscrowFinishOutcome.DONE;
    else if("tecNO_TARGET" === transactionResult)
        //escrow does not exist anymore
        return EscrowFinishOutcome.DONE;
    else if(typeof(transactionResult) === 'string' && transactionResult.length > 0)
        //every other result is a failed attempt. This includes 'tecNO_PERMISSION': the escrow can not be finished at the moment
        //(release time not reached on the ledger yet, or it has a condition). It is tried again and parked when it never works
        return EscrowFinishOutcome.FAILED;
    else
        return EscrowFinishOutcome.UNKNOWN;
}
