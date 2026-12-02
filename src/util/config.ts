//all settings are read from the environment. validateConfig() is called before the server starts

//address and port to listen on. The backend runs on the same host, so the default is loopback only
export const SERVER_HOST:string = process.env.SERVER_HOST || '127.0.0.1';
export const SERVER_PORT:number = process.env.SERVER_PORT ? Number(process.env.SERVER_PORT) : 4021;

//shared key between the backend and this service. The backend sends it in the 'x-executor-key' header
export const EXECUTOR_API_KEY:string = process.env.EXECUTOR_API_KEY;

//returns a list of configuration errors. The server must not start when this list is not empty
export function validateConfig(): string[] {
    let errors:string[] = [];

    if(!Number.isInteger(SERVER_PORT) || SERVER_PORT < 1 || SERVER_PORT > 65535)
        errors.push("SERVER_PORT is not a valid port number");

    if(!EXECUTOR_API_KEY || EXECUTOR_API_KEY.length < 32)
        errors.push("EXECUTOR_API_KEY is not set or shorter than 32 characters");

    return errors;
}
