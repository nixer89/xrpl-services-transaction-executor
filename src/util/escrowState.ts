//is an escrow still on the ledger? Used before a release (an escrow which is gone is not released again)
//and after a release, on a second node, before the job is deleted

export enum EscrowState {
    EXISTS = 'EXISTS',   //the escrow is on the validated ledger
    GONE = 'GONE',       //the escrow is not on the ledger anymore: released or cancelled
    UNKNOWN = 'UNKNOWN'  //no clear answer
}

//any client of the ledger library
export interface LedgerClient {
    request(request: any): Promise<any>
}

//asks the node for the escrow of 'owner' with the sequence of its EscrowCreate, on the given ledger ('validated' or a ledger number).
//returns EXISTS or GONE. Every other answer (ledger not there yet, ledger not validated, connection problem, ...) is thrown as error
export async function getEscrowState(client: LedgerClient, owner: string, sequence: number, ledgerIndex: number | 'validated'): Promise<EscrowState> {
    let response:any;

    try {
        response = await client.request({ command: 'ledger_entry', escrow: { owner: owner, seq: sequence }, ledger_index: ledgerIndex });
    } catch(err) {
        if(isEntryNotFound(err))
            return EscrowState.GONE;

        throw err;
    }

    let result:any = response && response.result;

    if(!result || result.validated !== true)
        throw new Error("ledger_entry: no answer from a validated ledger");

    if(!result.node || result.node.LedgerEntryType !== 'Escrow' || result.node.Account !== owner)
        throw new Error("ledger_entry: the answer is not the requested escrow");

    return EscrowState.EXISTS;
}

//the node answered that there is no such object on this ledger
function isEntryNotFound(err: any): boolean {
    return err != null && typeof err === 'object' && err.data != null && typeof err.data === 'object' && err.data.error === 'entryNotFound';
}
