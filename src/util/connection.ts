//error classes of the ledger library which mean: no (usable) connection to the node. They all extend its 'ConnectionError'
const CONNECTION_ERROR_NAMES:RegExp = /^(ConnectionError|NotConnectedError|DisconnectedError|TimeoutError|ResponseFormatError|RippledNotInitializedError)$/;
const CONNECTION_ERROR_IN_DETAILS:RegExp = /Full error details: \[(ConnectionError|NotConnectedError|DisconnectedError|TimeoutError|ResponseFormatError|RippledNotInitializedError)\(/;
const CONNECTION_ERROR_CODES:string[] = ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH'];

//true when the error says something about the connection to the node and nothing about the transaction:
//node not reachable, connection lost, no answer in time, node not ready
export function isConnectionError(err: any): boolean {
    if(!err || typeof(err) !== 'object')
        return false;

    let name:string = typeof(err.name) === 'string' ? err.name : "";
    let message:string = typeof(err.message) === 'string' ? err.message : "";

    if(CONNECTION_ERROR_NAMES.test(name))
        return true;

    //network errors of node itself
    if(typeof(err.code) === 'string' && CONNECTION_ERROR_CODES.includes(err.code))
        return true;

    //the library wraps a failed request while waiting for the validation into a plain error with the original error as text
    if(CONNECTION_ERROR_IN_DETAILS.test(message))
        return true;

    //e.g. 'Websocket connection never cleaned up.'
    return /websocket/i.test(message);
}
