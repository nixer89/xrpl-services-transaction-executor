import * as scheduler from 'node-schedule';
import { Client, EscrowFinish, Wallet } from 'xahau';
import { DB } from './db';
import * as config from './util/config';
import { EscrowFinishDb } from './util/types';
import { EscrowFinishOutcome, classifyEscrowFinishResult, getValidatedTransactionResult } from './util/transaction';
import { toSequenceNumber } from './util/validation';
import { walletFromSeed } from './util/wallet';

require('log-timestamp');

//result of one execution of a release job: what to do with the job + the transaction result (if there is one)
interface EscrowFinishExecution {
    outcome: EscrowFinishOutcome,
    transactionResult: string,
    //set when the job failed before a transaction was submitted
    error?: string
}

//one release job while it is executed: the connection it works with, and if the run has stopped waiting for it
interface EscrowFinishJob {
    client: Client,
    abandoned: boolean
}

//no single release job is allowed to block the execution for longer than this
const ESCROW_EXECUTION_TIMEOUT_MS:number = 10 * 60 * 1000;

export class EscrowExecutor {

    server:string = 'wss://xahau.network';
    server_test:string ='wss://xahau-test.net';
    xrpl_address:string = config.XRPL_ADDRESS;

    api:Client;
    api_test:Client;
    db:DB = new DB();
    wallet:Wallet;
    executionRunning:boolean = false;
    executionTimeoutMs:number = ESCROW_EXECUTION_TIMEOUT_MS;

    public async init() {

        this.wallet = this.createWallet();

        //the address is public information. It shows right away if the configured seed is the expected one
        console.log("the signing key belongs to the account " + this.wallet.classicAddress);

        if(this.wallet.classicAddress !== this.xrpl_address)
            console.log("INFO: the signing key does not belong to XRPL_ADDRESS (" + this.xrpl_address + "). The transactions of XRPL_ADDRESS are signed with it as regular key.");
    
        this.api = new Client(this.server);
        this.api_test = new Client(this.server_test);
        
        await this.db.initDb("escrowExecutor");
        await this.db.ensureIndexes();

        scheduler.scheduleJob({minute: 0}, () => this.loadEscrowsFromDbAndExecute());
        scheduler.scheduleJob({minute: 5}, () => this.loadEscrowsFromDbAndExecute());
        scheduler.scheduleJob({minute: 10}, () => this.loadEscrowsFromDbAndExecute());
        scheduler.scheduleJob({minute: 15}, () => this.loadEscrowsFromDbAndExecute());
        scheduler.scheduleJob({minute: 20}, () => this.loadEscrowsFromDbAndExecute());
        scheduler.scheduleJob({minute: 25}, () => this.loadEscrowsFromDbAndExecute());
        scheduler.scheduleJob({minute: 30}, () => this.loadEscrowsFromDbAndExecute());
        scheduler.scheduleJob({minute: 35}, () => this.loadEscrowsFromDbAndExecute());
        scheduler.scheduleJob({minute: 40}, () => this.loadEscrowsFromDbAndExecute());
        scheduler.scheduleJob({minute: 45}, () => this.loadEscrowsFromDbAndExecute());
        scheduler.scheduleJob({minute: 50}, () => this.loadEscrowsFromDbAndExecute());
        scheduler.scheduleJob({minute: 55}, () => this.loadEscrowsFromDbAndExecute());
    }

    private createWallet(): Wallet {
        try {
            return walletFromSeed(config.XRPL_SECRET);
        } catch(err) {
            //neither the value nor the original error is logged
            throw new Error("XRPL_SECRET is not a valid seed");
        }
    }

    public async addNewEscrow(escrow: EscrowFinishDb): Promise<any> {
        return this.db.saveEscrow(escrow);
    }

    public async deleteEscrow(escrow: EscrowFinishDb): Promise<boolean> {
        return this.db.deleteEscrowFinish(escrow.account, escrow.sequence, escrow.testnet);
    }

    public async escrowExists(escrow: EscrowFinishDb): Promise<boolean> {
        return this.db.escrowExists(escrow);
    }

    public async getEscrowsForAccount(account: string, testnet: boolean): Promise<EscrowFinishDb[]> {
        return this.db.getEscrowFinishByAccount(account, testnet);
    }

    private async loadEscrowsFromDbAndExecute(): Promise<void> {
        //one execution can take longer than the time between two schedules. Never run two of them in parallel
        if(this.executionRunning) {
            console.log("previous escrow execution is still running. Skipping this run.");
            return;
        }

        this.executionRunning = true;

        try {
            //load escrows which had to be executed within the last our and execute them now
            let startDate:Date = new Date(0);

            let endDate:Date = new Date();
            endDate.setMinutes(endDate.getMinutes()-5);

            let escrows:EscrowFinishDb[] = await this.db.getEscrowFinishByDates(startDate, endDate);

            if(!escrows) {
                //database error. The next scheduled run tries again
                console.log("could not load the escrows from the database. Trying again with the next run.");
                return;
            }

            for(let i = 0; i < escrows.length; i++) {
                try {
                    //the job keeps the connection it started with until it ends
                    let job:EscrowFinishJob = { client: !escrows[i].testnet ? this.api : this.api_test, abandoned: false };
                    let execution:EscrowFinishExecution = await this.withTimeout(this.executeEscrowFinish(escrows[i], job), this.executionTimeoutMs);

                    if(!execution) {
                        //no result in time: the run goes on without this job. It stays in the database and is tried again with the next run
                        job.abandoned = true;
                        this.replaceClient(escrows[i], job.client);
                        console.log("no result after " + (this.executionTimeoutMs/1000) + " seconds for escrow " + String(escrows[i].account).split("|")[0] + " with sequence " + escrows[i].sequence + ". Not waiting for it anymore, the next jobs get a new connection.");
                        continue;
                    }

                    if(EscrowFinishOutcome.DONE === execution.outcome)
                        await this.db.deleteEscrowFinish(escrows[i].account, escrows[i].sequence, escrows[i].testnet);
                    else if(EscrowFinishOutcome.FAILED === execution.outcome)
                        await this.handleFailedAttempt(escrows[i], execution.transactionResult || execution.error);
                } catch(err) {
                    //one escrow must not stop the others
                    console.log("error executing escrow " + String(escrows[i].account).split("|")[0] + " with sequence " + escrows[i].sequence + ": " + (err && err.message ? err.message : JSON.stringify(err)));
                }
            }
        } catch(err) {
            console.log("error in escrow execution run: " + (err && err.message ? err.message : JSON.stringify(err)));
        } finally {
            this.executionRunning = false;
        }
    }

    //only executions which came back with a failed transaction result are counted (no connection errors).
    //after MAX_FAILED_ATTEMPTS the escrow is parked: it stays in the database but is not executed anymore
    private async handleFailedAttempt(escrow: EscrowFinishDb, transactionResult: string): Promise<void> {
        let failedAttempts:number = (Number.isInteger(escrow.failedAttempts) && escrow.failedAttempts > 0 ? escrow.failedAttempts : 0) + 1;
        let park:boolean = failedAttempts >= config.MAX_FAILED_ATTEMPTS;

        let stored:boolean = await this.db.setFailedAttempts(escrow.account, escrow.sequence, escrow.testnet, failedAttempts, transactionResult, park);

        if(park) {
            let escrowInfo:string = "account: " + escrow.account.split("|")[0] + " | sequence: " + escrow.sequence + " | testnet: " + escrow.testnet + " | finishafter: " + (escrow.finishafter instanceof Date ? escrow.finishafter.toISOString() : escrow.finishafter) + " | last result: " + transactionResult;

            if(stored)
                console.log("ALERT: escrow release PARKED after " + failedAttempts + " failed attempts. It will not be executed anymore. " + escrowInfo);
            else
                console.log("ALERT: escrow release has " + failedAttempts + " failed attempts but could NOT be parked in the database. " + escrowInfo);
        }
    }

    //resolves with null when the promise has no result after the given time
    private withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
        let timer:NodeJS.Timeout;

        let timeout:Promise<T> = new Promise<T>(resolve => {
            timer = setTimeout(() => resolve(null), timeoutMs);
        });

        return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
    }

    //a job which is not waited for anymore still works with its connection and closes it when it ends, at any later time.
    //the following jobs must not share this connection: they get a new one and the old one is closed
    private replaceClient(escrow: EscrowFinishDb, oldClient: Client): void {
        if(!escrow.testnet) {
            if(this.api === oldClient)
                this.api = new Client(this.server);
        } else {
            if(this.api_test === oldClient)
                this.api_test = new Client(this.server_test);
        }

        try {
            oldClient.disconnect().catch(() => { /* the old connection is not used anymore */ });
        } catch(err) {
            //the old connection is not used anymore
        }
    }

    private async executeEscrowFinish(escrow: EscrowFinishDb, job: EscrowFinishJob, retry?: boolean): Promise<EscrowFinishExecution> {
        try {
            console.log("preparing escrow: " + JSON.stringify(escrow));

            //old entries can have the sequence as string, but a transaction needs it as number.
            //a job without a valid sequence can never be executed: failed attempt, no transaction and no second try
            let offerSequence:number = toSequenceNumber(escrow.sequence);

            if(offerSequence == null) {
                console.log("the sequence of this escrow is not a valid number. No transaction submitted.");
                return { outcome: EscrowFinishOutcome.FAILED, transactionResult: null, error: "invalid sequence" };
            }

            let apiToUse:Client = job.client;

            if(!apiToUse.isConnected())
                await apiToUse.connect();

            //the run does not wait for this job anymore: nothing is submitted
            if(job.abandoned) {
                if(apiToUse.isConnected())
                    await apiToUse.disconnect();

                return { outcome: EscrowFinishOutcome.UNKNOWN, transactionResult: null };
            }
            
            let escrowFinish:EscrowFinish = {
                Account: this.xrpl_address,
                OfferSequence: offerSequence,
                Owner: escrow.account,
                TransactionType: 'EscrowFinish',
                NetworkID: escrow.testnet ? 21338 : 21337
            }

            console.log("submitting escrowFinish transaction")
            let result = await apiToUse.submitAndWait(escrowFinish, {autofill: true, wallet: this.wallet});
            console.log("submitting result: " + JSON.stringify(result));

            if(apiToUse.isConnected())
                await apiToUse.disconnect();
                
            //only a validated transaction with a readable result code counts. Everything else is handled as 'not successful'
            let transactionResult:string = getValidatedTransactionResult(result);
            let execution:EscrowFinishExecution = { outcome: classifyEscrowFinishResult(transactionResult), transactionResult: transactionResult };

            if(EscrowFinishOutcome.DONE === execution.outcome || retry || job.abandoned)
                return execution;

            //not successful: try it a second time right away
            let secondExecution:EscrowFinishExecution = await this.executeEscrowFinish(escrow, job, true);

            //the run counts as failed attempt when at least one of the two transactions came back with a failure code
            if(EscrowFinishOutcome.UNKNOWN === secondExecution.outcome && EscrowFinishOutcome.FAILED === execution.outcome)
                return execution;
            else
                return secondExecution;
        } catch(err) {
            console.log(err);
            return { outcome: EscrowFinishOutcome.UNKNOWN, transactionResult: null };
        }
    }

    public getCurrentEscrowCount(): Promise<number> {
        return this.db.getCurrentEscrowCount();
    }

    public getNextOrLastEscrowRelease(sort: number): Promise<number> {
        return this.db.getNextOrLastEscrowRelease(sort);
    }
}
