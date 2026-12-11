//the fee of a release transaction is filled in from the answer of the node. It is checked before the transaction is signed:
//only a string of digits (drops) which is not higher than the limit is accepted. Everything else is never signed
export function isFeeWithinLimit(fee: any, maxFeeDrops: number): boolean {
    //15 digits are still exact as number. A fee with more digits is far above every limit
    if(typeof fee !== 'string' || !/^[0-9]{1,15}$/.test(fee))
        return false;

    if(!Number.isSafeInteger(maxFeeDrops) || maxFeeDrops < 1)
        return false;

    return Number(fee) <= maxFeeDrops;
}
