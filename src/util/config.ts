//all settings are read from the environment. validateConfig() is called before the server starts

//address and port to listen on. The backend runs on the same host, so the default is loopback only
export const SERVER_HOST:string = process.env.SERVER_HOST || '127.0.0.1';
export const SERVER_PORT:number = process.env.SERVER_PORT ? Number(process.env.SERVER_PORT) : 4421;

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

//a release job is parked (kept in the database, but not executed anymore) after this number of failed attempts.
//only attempts which came back with a transaction result are counted, connection problems are not.
//one attempt is counted per run and there is a run every 5 minutes: 288 = about 24 hours
export const MAX_FAILED_ATTEMPTS:number = process.env.MAX_FAILED_ATTEMPTS ? Number(process.env.MAX_FAILED_ATTEMPTS) : 288;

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

    return errors;
}
