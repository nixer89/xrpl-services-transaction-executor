import { isValidClassicAddress } from 'xrpl';

//checks for everything which comes in through the api (body and path parameters)

const ACCOUNT_FORMAT:RegExp = /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/;
const MAX_SEQUENCE:number = 4294967295; //UInt32
const MIN_FINISH_AFTER:number = Date.UTC(2020, 0, 1);

//classic account address: format and checksum. Nothing else is accepted, e.g. no 'address|memo' value
export function isValidXRPAddress(account: any): boolean {
    try {
        return typeof account === 'string' && ACCOUNT_FORMAT.test(account) && isValidClassicAddress(account);
    } catch(err) {
        //no valid address
        return false;
    }
}

//sequence in a JSON body: has to be a number
export function isValidSequence(sequence: any): boolean {
    return typeof sequence === 'number' && Number.isInteger(sequence) && sequence > 0 && sequence <= MAX_SEQUENCE;
}

//sequence as path parameter: digits only. Returns null when it is not a valid sequence
export function parseSequenceParam(sequence: any): number {
    if(typeof sequence !== 'string' || !/^[0-9]{1,10}$/.test(sequence))
        return null;

    let parsed:number = Number(sequence);

    return isValidSequence(parsed) ? parsed : null;
}

//sequence of a stored release job. Old entries can have it as string: a string of digits is converted to the number.
//returns null when it is not a valid sequence
export function toSequenceNumber(sequence: any): number {
    if(typeof sequence === 'string')
        return parseSequenceParam(sequence);

    return isValidSequence(sequence) ? sequence : null;
}

//testnet as path parameter: 'true' or 'false'. Returns null for everything else
export function parseTestnetParam(testnet: any): boolean {
    if(testnet === 'true')
        return true;
    else if(testnet === 'false')
        return false;
    else
        return null;
}

//date as string or as number (milliseconds). Returns null when it is not a valid date
export function parseDate(value: any): Date {
    if(!(typeof value === 'string' && value.length > 0) && !(typeof value === 'number' && Number.isFinite(value)))
        return null;

    let date:Date = new Date(value);

    return isNaN(date.getTime()) ? null : date;
}

//release time of a job. Same as parseDate(), but dates before 2020 are not accepted: such a value is not a real release time
//(e.g. seconds instead of milliseconds) and the job would be executed with the very next run
export function parseFinishAfter(value: any): Date {
    let date:Date = parseDate(value);

    return date && date.getTime() >= MIN_FINISH_AFTER ? date : null;
}

//checks for the records of the database. Every value of a release job is checked before it goes into a transaction or into a database filter

const MAX_MEMOS:number = 3;
const MEMO_FIELDS:string[] = ['MemoData', 'MemoType', 'MemoFormat'];
const HEX_FORMAT:RegExp = /^([0-9A-Fa-f]{2})*$/;

//the account field of a stored release job
export interface EscrowAccount {
    address: string,
    //memos of the EscrowCreate, only in old entries. null when there are none
    memos: any[]
}

//account of a stored release job: an address, or (old entries) '<address>|<memos as JSON>'.
//the memos have to be an array of at most 3 entries {Memo: {MemoData?, MemoType?, MemoFormat?}} with hex values.
//returns null when the value is anything else
export function parseEscrowAccount(account: any): EscrowAccount {
    if(typeof account !== 'string')
        return null;

    let separator:number = account.indexOf("|");

    if(separator < 0)
        return isValidXRPAddress(account) ? { address: account, memos: null } : null;

    let address:string = account.substring(0, separator);
    let memos:any[] = parseMemos(account.substring(separator + 1));

    return isValidXRPAddress(address) && memos ? { address: address, memos: memos } : null;
}

function parseMemos(json: string): any[] {
    let memos:any;

    try {
        memos = JSON.parse(json);
    } catch(err) {
        return null;
    }

    return Array.isArray(memos) && memos.length <= MAX_MEMOS && memos.every(isValidMemo) ? memos : null;
}

function isValidMemo(entry: any): boolean {
    if(!isPlainObject(entry) || Object.keys(entry).length !== 1 || !isPlainObject(entry.Memo))
        return false;

    return Object.keys(entry.Memo).every(field => MEMO_FIELDS.includes(field) && typeof entry.Memo[field] === 'string' && HEX_FORMAT.test(entry.Memo[field]));
}

function isPlainObject(value: any): boolean {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

//a release job as it is loaded from the database: account (see parseEscrowAccount), sequence as number or (old entries) as string of digits,
//testnet as boolean and finishafter as date
export function isValidEscrowRecord(record: any): boolean {
    return isPlainObject(record)
        && parseEscrowAccount(record.account) != null
        && toSequenceNumber(record.sequence) != null
        && typeof record.testnet === 'boolean'
        && record.finishafter instanceof Date && !isNaN(record.finishafter.getTime());
}

//the values which select one release job in a database filter: a string, a sequence (number, or a string of digits for old entries) and a boolean.
//never an object, so the filter can not contain a query operator
export function isValidEscrowKey(account: any, sequence: any, testnet: any): boolean {
    return typeof account === 'string' && account.length > 0
        && (typeof sequence === 'number' || typeof sequence === 'string') && toSequenceNumber(sequence) != null
        && typeof testnet === 'boolean';
}

//the backend sends the JSON as plain text. Accept this and also an already parsed JSON body.
//returns the JSON object, or null when the body is not a JSON object
export function parseJsonBody(body: any): any {
    try {
        let parsed:any = typeof body === 'string' ? JSON.parse(body) : body;

        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) && !Buffer.isBuffer(parsed) ? parsed : null;
    } catch(err) {
        return null;
    }
}
