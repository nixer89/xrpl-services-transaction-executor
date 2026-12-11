//all settings are read from the environment. validateConfig() is called before the server starts

import { parseNodeList } from './nodes';

//address and port to listen on. The backend runs on the same host, so the default is loopback only
export const SERVER_HOST:string = process.env.SERVER_HOST || '127.0.0.1';
export const SERVER_PORT:number = process.env.SERVER_PORT ? Number(process.env.SERVER_PORT) : 4021;

//shared key between the backend and this service. The backend sends it in the 'x-executor-key' header
export const EXECUTOR_API_KEY:string = process.env.EXECUTOR_API_KEY;

//wallet which signs the EscrowFinish transactions. Both values are required, there is no default.
//XRPL_SECRET is the seed of XRPL_ADDRESS, or the seed of a regular key which is set on XRPL_ADDRESS
export const XRPL_ADDRESS:string = process.env.XRPL_ADDRESS;
export const XRPL_SECRET:string = process.env.XRPL_SECRET;

//database. MONGO_URL (full connection string, can contain credentials and tls options) wins over DB_IP
export const DB_IP:string = process.env.DB_IP || '127.0.0.1';
export const MONGO_URL:string = process.env.MONGO_URL || ('mongodb://' + DB_IP + ':27017');

export const FASTIFY_LOG_FILE:string = process.env.FASTIFY_LOG_FILE || '/home/ubuntu/fastify-logs/fastify.log';

//nodes of each network: comma separated list of 'wss://' addresses. The first one is used, the next one when it fails
export const DEFAULT_NODES_MAINNET:string[] = ['wss://s2.ripple.com', 'wss://xrplcluster.com'];
export const DEFAULT_NODES_TESTNET:string[] = ['wss://s.altnet.rippletest.net:51233', 'wss://testnet.xrpl-labs.com'];
export const XRPL_NODES_MAINNET:string[] = parseNodeList(process.env.XRPL_NODES_MAINNET, DEFAULT_NODES_MAINNET);
export const XRPL_NODES_TESTNET:string[] = parseNodeList(process.env.XRPL_NODES_TESTNET, DEFAULT_NODES_TESTNET);

//a release job is parked (kept in the database, but not executed anymore) after this number of failed attempts.
//only attempts which came back with a transaction result are counted, connection problems are not.
//the first FAILED_ATTEMPTS_AT_EVERY_RUN attempts are made at every run (every 5 minutes), after that one attempt per hour: 24 = about 1 day
export const MAX_FAILED_ATTEMPTS:number = process.env.MAX_FAILED_ATTEMPTS ? Number(process.env.MAX_FAILED_ATTEMPTS) : 24;

//a release job is parked after this number of attempts which ended with an error from the node, without a validated transaction result
//(e.g. 'too busy', transaction not included in a ledger). Connection problems and timeouts are not counted. One per run: 288 = about 1 day
export const MAX_ERROR_ATTEMPTS:number = process.env.MAX_ERROR_ATTEMPTS ? Number(process.env.MAX_ERROR_ATTEMPTS) : 288;

//a release job with a failed attempt is tried again at every run until it has this number of failed attempts.
//after that it is tried once per RETRY_INTERVAL_AFTER_FAILURES_MS
export const FAILED_ATTEMPTS_AT_EVERY_RUN:number = 3;
export const RETRY_INTERVAL_AFTER_FAILURES_MS:number = 60 * 60 * 1000;

//each run executes all due mainnet jobs first, then at most this number of testnet jobs
export const MAX_TESTNET_JOBS_PER_RUN:number = 10;

//highest transaction fee (in drops) a release transaction is signed with. The fee comes from the node: a transaction with a higher fee is not signed.
//default 100000 drops = 0.1 XRP (0.1 XAH). Only digits are accepted, everything else makes validateConfig() fail
export const MAX_FEE_DROPS:number = process.env.MAX_FEE_DROPS ? parseWholeNumber(process.env.MAX_FEE_DROPS) : 100000;

//a string of digits as number, NaN for everything else
function parseWholeNumber(value: string): number {
    return /^[0-9]{1,15}$/.test(value.trim()) ? Number(value.trim()) : NaN;
}

//returns a list of configuration errors. The server must not start when this list is not empty
export function validateConfig(): string[] {
    let errors:string[] = [];

    if(!Number.isInteger(SERVER_PORT) || SERVER_PORT < 1 || SERVER_PORT > 65535)
        errors.push("SERVER_PORT is not a valid port number");

    if(!EXECUTOR_API_KEY || EXECUTOR_API_KEY.length < 32)
        errors.push("EXECUTOR_API_KEY is not set or shorter than 32 characters");
    else if(!/^[\x21-\x7e]+$/.test(EXECUTOR_API_KEY))
        //the key is sent as http header. With other characters the header would never be equal to the key
        errors.push("EXECUTOR_API_KEY has to consist of printable ASCII characters without spaces");

    if(!XRPL_ADDRESS)
        errors.push("XRPL_ADDRESS is not set");
    else if(!/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(XRPL_ADDRESS))
        errors.push("XRPL_ADDRESS is not a valid account address");

    if(!XRPL_SECRET)
        errors.push("XRPL_SECRET is not set");

    if(!/^mongodb(\+srv)?:\/\//.test(MONGO_URL))
        errors.push("MONGO_URL has to start with mongodb:// or mongodb+srv://");

    if(!Number.isInteger(MAX_FAILED_ATTEMPTS) || MAX_FAILED_ATTEMPTS < 1)
        errors.push("MAX_FAILED_ATTEMPTS is not a positive number");

    if(!Number.isInteger(MAX_ERROR_ATTEMPTS) || MAX_ERROR_ATTEMPTS < 1)
        errors.push("MAX_ERROR_ATTEMPTS is not a positive number");

    if(!XRPL_NODES_MAINNET)
        errors.push("XRPL_NODES_MAINNET has to be a comma separated list of different wss:// addresses (at most 10)");

    if(!XRPL_NODES_TESTNET)
        errors.push("XRPL_NODES_TESTNET has to be a comma separated list of different wss:// addresses (at most 10)");

    if(!Number.isSafeInteger(MAX_FEE_DROPS) || MAX_FEE_DROPS < 1)
        errors.push("MAX_FEE_DROPS is not a positive whole number");

    return errors;
}
