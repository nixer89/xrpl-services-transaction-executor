//result code (e.g. 'tesSUCCESS', 'tecNO_TARGET') of a validated transaction, taken from the response of client.submitAndWait().
//returns null when the response is not a validated transaction with readable metadata
export function getValidatedTransactionResult(response: any): string {
    if(response && response.result && response.result.validated === true && response.result.meta && typeof(response.result.meta) === 'object' && typeof(response.result.meta.TransactionResult) === 'string')
        return response.result.meta.TransactionResult;
    else
        return null;
}
