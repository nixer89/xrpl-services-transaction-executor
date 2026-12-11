import * as scheduler from 'node-schedule';
import { AccountObjectsRequest, Client, EscrowCreate, EscrowFinish, TransactionEntryRequest, TxRequest, Wallet, rippleTimeToISOTime } from 'xrpl';
import { ObjectId } from 'mongodb';
import { DB } from './db';
import * as config from './util/config';
import { alert, clean } from './util/alert';
import { EscrowFinishDb } from './util/types';
import { EscrowFinishOutcome, classifyEscrowFinishResult, getValidatedTransactionResult } from './util/transaction';
import { isConnectionError } from './util/connection';
import { isFeeWithinLimit } from './util/fee';
import { EscrowAccount, isValidEscrowRecord, parseEscrowAccount, toSequenceNumber } from './util/validation';
import { walletFromSeed } from './util/wallet';
import { selectJobsForRun } from './util/schedule';
import { NodePool } from './util/nodes';
import { EscrowState, getEscrowState } from './util/escrowState';
import { Escrow } from 'xrpl/dist/npm/models/ledger';

require('log-timestamp');

//result of one execution of a release job: what to do with the job + the transaction result (if there is one)
interface EscrowFinishExecution {
    outcome: EscrowFinishOutcome,
    transactionResult: string,
    //set when the job failed before a transaction was submitted
    error?: string,
    //set when the node asked for a fee above MAX_FEE_DROPS: the fee it asked for. Nothing was signed
    refusedFee?: string,
    //set when the attempt ended with an error from the node and without a validated transaction result (not a connection problem)
    nodeError?: string,
    //set when the attempt ended with a connection problem: the next jobs use the next node
    connectionProblem?: boolean,
    //set when the escrow was already gone before a transaction (confirmed by the second node): the job is removed without a transaction
    alreadyReleased?: boolean,
    //set when the second node did not confirm that the escrow is gone: EXISTS (it still has the escrow) or UNKNOWN (no answer).
    //the job stays. As long as the first node reports the escrow as gone, no transaction is sent for it
    notConfirmed?: EscrowState
}

//one release job while it is executed: the connection it works with, its node, the node which confirms a release, and if the run has stopped waiting for it
interface EscrowFinishJob {
    client: Client,
    node: string,
    confirmationNode: string,
    abandoned: boolean
}

//a second node has to confirm that the escrow is gone before a job is deleted. Its ledger can be a few seconds behind: some tries with a pause
const CONFIRMATION_TRIES:number = 4;
const CONFIRMATION_PAUSE_MS:number = 3000;

//the release jobs of one network in one run
interface RunStatistics {
    //jobs which came back with a validated transaction result (successful or not)
    validatedResults: number,
    //jobs which were tried and stay in the database without any result (error, no validated transaction, no answer in time)
    withoutResult: number,
    firstWithoutResult: EscrowFinishDb,
    //jobs which were not signed because the node asked for a fee above MAX_FEE_DROPS
    refusedFees: number,
    firstRefusedFee: string,
    firstRefusedFeeNode: string,
    //jobs whose release the second node did not confirm: it still has the escrow / it gave no answer
    secondNodeHasEscrow: number,
    secondNodeWithoutAnswer: number,
    firstNotConfirmed: EscrowFinishDb,
    //the nodes the jobs of this run worked with, and the nodes which confirmed
    nodes: string[],
    confirmationNodes: string[]
}

//no single release job is allowed to block the execution for longer than this
const ESCROW_EXECUTION_TIMEOUT_MS:number = 10 * 60 * 1000;

export class EscrowExecutor {

    xrpl_address:string = config.XRPL_ADDRESS;

    mainnetNodes:NodePool<Client>;
    testnetNodes:NodePool<Client>;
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
    
        this.mainnetNodes = new NodePool<Client>("mainnet", config.XRPL_NODES_MAINNET, url => new Client(url));
        this.testnetNodes = new NodePool<Client>("testnet", config.XRPL_NODES_TESTNET, url => new Client(url));

        console.log("mainnet nodes: " + this.mainnetNodes.urls.join(", ") + " | testnet nodes: " + this.testnetNodes.urls.join(", "));

        [this.mainnetNodes, this.testnetNodes].filter(nodes => nodes.urls.length < 2).forEach(nodes => {
            console.log("INFO: only one " + nodes.network + " node. A release on " + nodes.network + " is confirmed on the same node, over a second connection.");
        });
        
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

        //setTimeout(() => {
        //    this.fetchEscrowsFromXrplAndInsertIntoDb();
        //});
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
            //the start of the run decides which jobs are due, and it is stored as time of the attempt
            let runStart:Date = new Date();

            //load escrows which had to be executed within the last our and execute them now
            let startDate:Date = new Date(0);

            let endDate:Date = new Date(runStart.getTime());
            endDate.setMinutes(endDate.getMinutes()-5);

            let loadedEscrows:EscrowFinishDb[] = await this.db.getEscrowFinishByDates(startDate, endDate);

            if(!loadedEscrows) {
                //database error. The next scheduled run tries again
                console.log("could not load the escrows from the database. Trying again with the next run.");
                return;
            }

            let validEscrows:EscrowFinishDb[] = this.skipInvalidRecords(loadedEscrows);

            //jobs with failed attempts wait for their next attempt. Mainnet jobs first, then a limited number of testnet jobs
            let escrows:EscrowFinishDb[] = selectJobsForRun(validEscrows, runStart, {
                failedAttemptsAtEveryRun: config.FAILED_ATTEMPTS_AT_EVERY_RUN,
                retryIntervalMs: config.RETRY_INTERVAL_AFTER_FAILURES_MS,
                maxTestnetJobs: config.MAX_TESTNET_JOBS_PER_RUN
            });

            if(validEscrows.length > 0)
                console.log(validEscrows.length + " due release job(s), " + escrows.length + " executed in this run (" + escrows.filter(escrow => !escrow.testnet).length + " mainnet, " + escrows.filter(escrow => escrow.testnet).length + " testnet). The others wait for their next attempt or for a later run.");

            let mainnetStatistics:RunStatistics = this.newRunStatistics();
            let testnetStatistics:RunStatistics = this.newRunStatistics();

            for(let i = 0; i < escrows.length; i++) {
                try {
                    let statistics:RunStatistics = !escrows[i].testnet ? mainnetStatistics : testnetStatistics;

                    //the job keeps the connection it started with until it ends
                    let nodes:NodePool<Client> = !escrows[i].testnet ? this.mainnetNodes : this.testnetNodes;
                    let job:EscrowFinishJob = { client: nodes.client, node: nodes.url, confirmationNode: nodes.confirmationUrl, abandoned: false };

                    if(!statistics.nodes.includes(job.node))
                        statistics.nodes.push(job.node);

                    if(!statistics.confirmationNodes.includes(job.confirmationNode))
                        statistics.confirmationNodes.push(job.confirmationNode);

                    let execution:EscrowFinishExecution = await this.withTimeout(this.executeEscrowFinish(escrows[i], job), this.executionTimeoutMs);

                    if(!execution) {
                        //no result in time: the run goes on without this job. It stays in the database and is tried again with the next run
                        job.abandoned = true;
                        console.log("no result after " + (this.executionTimeoutMs/1000) + " seconds for escrow " + clean(String(escrows[i].account).split("|")[0], 60) + " with sequence " + clean(String(escrows[i].sequence), 20) + ". Not waiting for it anymore.");
                        this.switchNode(nodes, job, "no result in time");
                        this.countJobWithoutResult(statistics, escrows[i]);
                        continue;
                    }

                    if(execution.connectionProblem)
                        this.switchNode(nodes, job, "connection problem");

                    //a refused fee has its own alert. Such a job is not counted as job without result
                    if(execution.refusedFee != null)
                        this.countRefusedFee(statistics, execution.refusedFee, job.node);

                    //a release which the second node did not confirm has its own alert
                    if(execution.notConfirmed != null)
                        this.countNotConfirmed(statistics, escrows[i], execution.notConfirmed);

                    if(execution.transactionResult != null || execution.alreadyReleased)
                        statistics.validatedResults++;
                    else if(EscrowFinishOutcome.UNKNOWN === execution.outcome && execution.refusedFee == null && execution.notConfirmed == null)
                        this.countJobWithoutResult(statistics, escrows[i]);

                    if(EscrowFinishOutcome.DONE === execution.outcome)
                        await this.db.deleteEscrowFinish(escrows[i].account, escrows[i].sequence, escrows[i].testnet);
                    else if(EscrowFinishOutcome.FAILED === execution.outcome)
                        await this.handleFailedAttempt(escrows[i], execution.transactionResult || execution.error, runStart);
                    else if(execution.nodeError != null)
                        await this.handleErrorAttempt(escrows[i], execution.nodeError, runStart);
                } catch(err) {
                    //one escrow must not stop the others
                    console.log("error executing escrow " + clean(String(escrows[i].account).split("|")[0], 60) + " with sequence " + clean(String(escrows[i].sequence), 20) + ": " + clean(err && err.message ? err.message : err));
                }
            }

            this.alertRunWithoutResult(mainnetStatistics, testnetStatistics);
            this.alertRefusedFees(mainnetStatistics, testnetStatistics);
            this.alertNotConfirmed(mainnetStatistics, testnetStatistics);
        } catch(err) {
            console.log("error in escrow execution run: " + (err && err.message ? err.message : JSON.stringify(err)));
        } finally {
            this.executionRunning = false;
        }
    }

    //every loaded record is checked before its values go into a transaction or into a database filter.
    //a record which fails is not touched at all: no transaction, no update, no delete. One line per run, as long as it stays in the database
    private skipInvalidRecords(escrows: EscrowFinishDb[]): EscrowFinishDb[] {
        let validEscrows:EscrowFinishDb[] = [];
        let skipped:number = 0;
        let firstSkippedId:any = null;

        for(let i = 0; i < escrows.length; i++) {
            if(isValidEscrowRecord(escrows[i])) {
                validEscrows.push(escrows[i]);
            } else {
                if(skipped == 0)
                    firstSkippedId = escrows[i] ? (escrows[i] as any)._id : null;

                skipped++;
            }
        }

        if(skipped > 0)
            alert(skipped + " due release job(s) in the database have invalid values and are skipped: no transaction, no update, no delete. First one: _id " + this.describeId(firstSkippedId) + ". Check these records.");

        return validEscrows;
    }

    private describeId(id: any): string {
        return id instanceof ObjectId ? "ObjectId(" + id.toHexString() + ")" : clean(id, 100);
    }

    private newRunStatistics(): RunStatistics {
        return { validatedResults: 0, withoutResult: 0, firstWithoutResult: null, refusedFees: 0, firstRefusedFee: null, firstRefusedFeeNode: null,
                 secondNodeHasEscrow: 0, secondNodeWithoutAnswer: 0, firstNotConfirmed: null, nodes: [], confirmationNodes: [] };
    }

    private countNotConfirmed(statistics: RunStatistics, escrow: EscrowFinishDb, state: EscrowState): void {
        if(EscrowState.EXISTS === state)
            statistics.secondNodeHasEscrow++;
        else
            statistics.secondNodeWithoutAnswer++;

        if(!statistics.firstNotConfirmed)
            statistics.firstNotConfirmed = escrow;
    }

    //a node reported an escrow as gone (successful release, or already gone before the release) and the second node did not confirm it.
    //the jobs stay in the database; no transaction is sent for them while the first node reports the escrow as gone. One line per run
    private alertNotConfirmed(mainnetStatistics: RunStatistics, testnetStatistics: RunStatistics): void {
        let networks:string[] = [];

        [{ network: "mainnet", statistics: mainnetStatistics }, { network: "testnet", statistics: testnetStatistics }].forEach(entry => {
            let statistics:RunStatistics = entry.statistics;

            if(statistics.secondNodeHasEscrow + statistics.secondNodeWithoutAnswer == 0)
                return;

            networks.push(entry.network + " (nodes " + statistics.nodes.join(", ") + ", confirmed by " + statistics.confirmationNodes.join(", ") + "): "
                + statistics.secondNodeHasEscrow + " job(s) where the second node still has the escrow, " + statistics.secondNodeWithoutAnswer + " job(s) without an answer from the second node."
                + " First one: account " + clean(String(statistics.firstNotConfirmed.account).split("|")[0], 60) + " with sequence " + clean(String(statistics.firstNotConfirmed.sequence), 20) + ".");
        });

        if(networks.length > 0)
            alert("escrow release reported by a node but NOT confirmed by a second node. " + networks.join(" ") + " The jobs stay in the database. No transaction is sent for them as long as the node reports the escrow as gone. When the second node still has the escrow, check both nodes.");
    }

    private countJobWithoutResult(statistics: RunStatistics, escrow: EscrowFinishDb): void {
        statistics.withoutResult++;

        if(!statistics.firstWithoutResult)
            statistics.firstWithoutResult = escrow;
    }

    //jobs were due and were tried, but not a single transaction came back with a validated result: nothing is released and nothing fails visibly.
    //this happens e.g. with a wrong signing key, without XRP for the fees or without connection to the node.
    //one line per run, as long as it stays like this
    private alertRunWithoutResult(mainnetStatistics: RunStatistics, testnetStatistics: RunStatistics): void {
        let networks:string[] = [];

        if(mainnetStatistics.withoutResult > 0 && mainnetStatistics.validatedResults == 0)
            networks.push(this.describeJobsWithoutResult("mainnet", mainnetStatistics.nodes.join(", "), mainnetStatistics));

        if(testnetStatistics.withoutResult > 0 && testnetStatistics.validatedResults == 0)
            networks.push(this.describeJobsWithoutResult("testnet", testnetStatistics.nodes.join(", "), testnetStatistics));

        if(networks.length > 0)
            alert("escrow execution run without a single validated transaction result. " + networks.join(" ") + " The jobs stay in the database and are tried again. Check the signing key, the balance of XRPL_ADDRESS and the connection to the node.");
    }

    private describeJobsWithoutResult(network: string, server: string, statistics: RunStatistics): string {
        let firstJob:EscrowFinishDb = statistics.firstWithoutResult;

        return network + " (" + server + "): " + statistics.withoutResult + " due job(s) tried, none has a result. First one: account " + clean(String(firstJob.account).split("|")[0], 60) + " with sequence " + clean(String(firstJob.sequence), 20) + ".";
    }

    private countRefusedFee(statistics: RunStatistics, fee: string, node: string): void {
        statistics.refusedFees++;

        if(statistics.firstRefusedFee == null) {
            statistics.firstRefusedFee = fee;
            statistics.firstRefusedFeeNode = node;
        }
    }

    //the node asked for a fee above MAX_FEE_DROPS: nothing was signed. One line per run, as long as it stays like this
    private alertRefusedFees(mainnetStatistics: RunStatistics, testnetStatistics: RunStatistics): void {
        let networks:string[] = [];

        if(mainnetStatistics.refusedFees > 0)
            networks.push(this.describeRefusedFees("mainnet", mainnetStatistics.firstRefusedFeeNode, mainnetStatistics));

        if(testnetStatistics.refusedFees > 0)
            networks.push(this.describeRefusedFees("testnet", testnetStatistics.firstRefusedFeeNode, testnetStatistics));

        if(networks.length > 0)
            alert("transaction fee asked by the node is above MAX_FEE_DROPS (" + config.MAX_FEE_DROPS + " drops). Nothing was signed. " + networks.join(" ") + " The jobs stay in the database, the attempts are not counted as failed. Check the node.");
    }

    private describeRefusedFees(network: string, server: string, statistics: RunStatistics): string {
        return network + " (" + server + "): " + statistics.refusedFees + " job(s) not signed, the node asked for a fee of " + clean(statistics.firstRefusedFee, 40) + " drops.";
    }

    //only executions which came back with a failed transaction result are counted (no connection errors).
    //after MAX_FAILED_ATTEMPTS the escrow is parked: it stays in the database but is not executed anymore
    private async handleFailedAttempt(escrow: EscrowFinishDb, transactionResult: string, attemptAt: Date): Promise<void> {
        let failedAttempts:number = (Number.isInteger(escrow.failedAttempts) && escrow.failedAttempts > 0 ? escrow.failedAttempts : 0) + 1;
        let park:boolean = failedAttempts >= config.MAX_FAILED_ATTEMPTS;

        let stored:boolean = await this.db.setFailedAttempts(escrow.account, escrow.sequence, escrow.testnet, failedAttempts, transactionResult, park, attemptAt);

        if(park)
            this.alertParked(escrow, failedAttempts + " failed attempts", transactionResult, stored);
    }

    //attempts which ended with an error from the node and without a validated transaction result (connection problems and timeouts are not counted).
    //they have their own counter: after MAX_ERROR_ATTEMPTS the escrow is parked
    private async handleErrorAttempt(escrow: EscrowFinishDb, nodeError: string, attemptAt: Date): Promise<void> {
        let errorAttempts:number = (Number.isInteger(escrow.errorAttempts) && escrow.errorAttempts > 0 ? escrow.errorAttempts : 0) + 1;
        let park:boolean = errorAttempts >= config.MAX_ERROR_ATTEMPTS;

        let stored:boolean = await this.db.setErrorAttempts(escrow.account, escrow.sequence, escrow.testnet, errorAttempts, nodeError, park, attemptAt);

        if(park)
            this.alertParked(escrow, errorAttempts + " attempts with an error from the node", nodeError, stored);
    }

    private alertParked(escrow: EscrowFinishDb, attempts: string, lastResult: string, stored: boolean): void {
        let escrowInfo:string = "account: " + clean(String(escrow.account).split("|")[0], 60) + " | sequence: " + clean(String(escrow.sequence), 20) + " | testnet: " + clean(String(escrow.testnet), 10) + " | finishafter: " + clean(escrow.finishafter instanceof Date ? escrow.finishafter.toISOString() : String(escrow.finishafter), 40) + " | last result: " + clean(String(lastResult), 60);

        if(stored)
            alert("escrow release PARKED after " + attempts + ". It is not executed anymore, until the same escrow is added again through the api. " + escrowInfo);
        else
            alert("escrow release has " + attempts + " but could NOT be parked in the database. " + escrowInfo);
    }

    //resolves with null when the promise has no result after the given time
    private withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
        let timer:NodeJS.Timeout;

        let timeout:Promise<T> = new Promise<T>(resolve => {
            timer = setTimeout(() => resolve(null), timeoutMs);
        });

        return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
    }

    //the node of the job failed (connection problem, no result in time): the following jobs of this network work with the next node of the list, over a new connection.
    //a job which is not waited for anymore still works with its connection and closes it when it ends, at any later time. The old connection is closed here as well
    private switchNode(nodes: NodePool<Client>, job: EscrowFinishJob, reason: string): void {
        if(nodes.switchToNextNode(job.client))
            console.log(nodes.network + " node " + job.node + ": " + reason + ". The next jobs use " + nodes.url + ".");

        try {
            job.client.disconnect().catch(() => { /* the old connection is not used anymore */ });
        } catch(err) {
            //the old connection is not used anymore
        }
    }

    //one attempt per run. A failed attempt is tried again with a later run (see selectJobsForRun)
    private async executeEscrowFinish(escrow: EscrowFinishDb, job: EscrowFinishJob): Promise<EscrowFinishExecution> {
        try {
            console.log("preparing escrow: " + JSON.stringify(escrow));

            //old entries can have the sequence as string, but a transaction needs it as number.
            //a job without a valid sequence can never be executed: failed attempt and no transaction
            let offerSequence:number = toSequenceNumber(escrow.sequence);

            if(offerSequence == null) {
                console.log("the sequence of this escrow is not a valid number. No transaction submitted.");
                return { outcome: EscrowFinishOutcome.FAILED, transactionResult: null, error: "invalid sequence" };
            }

            //the address of the escrow owner. Old entries also have the memos of the EscrowCreate in this field: '<address>|<memos as JSON>'.
            //the record was checked when it was loaded, so this is only a second safety net: nothing is submitted
            let escrowAccount:EscrowAccount = parseEscrowAccount(escrow.account);

            if(!escrowAccount) {
                console.log("the account of this escrow is not valid. No transaction submitted.");
                return { outcome: EscrowFinishOutcome.UNKNOWN, transactionResult: null, error: "invalid account" };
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

            //is the escrow still there? An escrow which is already released (or cancelled) is not released again: no transaction.
            //the job is removed when the second node confirms that the escrow is gone, otherwise it stays and is checked again with the next run
            let owner:string = escrowAccount.address;

            if(EscrowState.GONE === await getEscrowState(apiToUse, owner, offerSequence, 'validated')) {
                if(apiToUse.isConnected())
                    await apiToUse.disconnect();

                console.log("the escrow is not on the ledger anymore (node " + job.node + "). No transaction. Asking " + job.confirmationNode + " to confirm it.");
                return await this.finishWhenConfirmed(job, owner, offerSequence, 'validated', null);
            }

            let escrowFinish:EscrowFinish = {
                Account: this.xrpl_address,
                OfferSequence: offerSequence,
                Owner: escrowAccount.address,
                TransactionType: 'EscrowFinish'
            }

            if(escrowAccount.memos && escrowAccount.memos.length > 0) {
                escrowFinish.Memos = escrowAccount.memos;
            }

            //the node fills in fee, account sequence and last ledger. The fee is checked before anything is signed
            let preparedEscrowFinish:EscrowFinish = await apiToUse.autofill(escrowFinish);

            if(!isFeeWithinLimit(preparedEscrowFinish.Fee, config.MAX_FEE_DROPS)) {
                console.log("the node asked for a fee of " + clean(preparedEscrowFinish.Fee, 40) + " drops, the limit is MAX_FEE_DROPS (" + config.MAX_FEE_DROPS + "). Nothing signed, the job stays in the database.");

                if(apiToUse.isConnected())
                    await apiToUse.disconnect();

                return { outcome: EscrowFinishOutcome.UNKNOWN, transactionResult: null, refusedFee: String(preparedEscrowFinish.Fee) };
            }

            let signedEscrowFinish = this.wallet.sign(preparedEscrowFinish);

            console.log("submitting escrowFinish transaction")
            let result = await apiToUse.submitAndWait(signedEscrowFinish.tx_blob);
            console.log("submitting result: " + JSON.stringify(result));

            if(apiToUse.isConnected())
                await apiToUse.disconnect();
                
            //only a validated transaction with a readable result code counts. Everything else is handled as 'not successful'
            let transactionResult:string = getValidatedTransactionResult(result);
            let outcome:EscrowFinishOutcome = classifyEscrowFinishResult(transactionResult);

            if(EscrowFinishOutcome.DONE !== outcome)
                return { outcome: outcome, transactionResult: transactionResult };

            //released, or the escrow was already gone (tecNO_TARGET). Before the job is deleted, a second node has to confirm that the escrow is gone,
            //on the ledger of the transaction or a later one
            let ledgerIndex:number | 'validated' = result && result.result && Number.isInteger(result.result.ledger_index) ? result.result.ledger_index : 'validated';

            return await this.finishWhenConfirmed(job, owner, offerSequence, ledgerIndex, transactionResult);
        } catch(err) {
            console.log(err);
            //a connection problem says nothing about the escrow: keep the job and try again with the next run, it is not counted.
            //the next jobs use the next node
            if(isConnectionError(err))
                return { outcome: EscrowFinishOutcome.UNKNOWN, transactionResult: null, connectionProblem: true };

            //an error from the node without a validated result (mainnet and testnet): counted, the job is parked after MAX_ERROR_ATTEMPTS
            return { outcome: EscrowFinishOutcome.UNKNOWN, transactionResult: null, nodeError: clean(err && err.message ? err.message : err, 200) };
        }
    }

    //the job is done (deleted) only when the second node confirms that the escrow is gone. Otherwise it stays in the database:
    //not counted as failed attempt, and the next run checks the escrow again before it sends a transaction
    private async finishWhenConfirmed(job: EscrowFinishJob, owner: string, offerSequence: number, ledgerIndex: number | 'validated', transactionResult: string): Promise<EscrowFinishExecution> {
        let state:EscrowState = await this.getEscrowStateOnSecondNode(job.confirmationNode, owner, offerSequence, ledgerIndex);

        if(EscrowState.GONE === state) {
            console.log("confirmed by " + job.confirmationNode + ": the escrow is not on the ledger anymore. The job is removed.");
            return { outcome: EscrowFinishOutcome.DONE, transactionResult: transactionResult, alreadyReleased: transactionResult == null };
        }

        console.log((EscrowState.EXISTS === state ? "NOT confirmed: " + job.confirmationNode + " still has the escrow." : "NOT confirmed: no answer from " + job.confirmationNode + ".") + " The job stays in the database.");
        return { outcome: EscrowFinishOutcome.UNKNOWN, transactionResult: transactionResult, notConfirmed: state };
    }

    //the state of the escrow on the second node, over its own connection. UNKNOWN when there is no clear answer after some tries
    //(its ledger is not there yet, connection problem, ...)
    private async getEscrowStateOnSecondNode(node: string, owner: string, offerSequence: number, ledgerIndex: number | 'validated'): Promise<EscrowState> {
        let client:Client = new Client(node);

        try {
            for(let i = 1; i <= CONFIRMATION_TRIES; i++) {
                try {
                    if(!client.isConnected())
                        await client.connect();

                    return await getEscrowState(client, owner, offerSequence, ledgerIndex);
                } catch(err) {
                    console.log("confirmation on " + node + ", try " + i + " of " + CONFIRMATION_TRIES + ": " + clean(err && err.message ? err.message : err, 200));

                    if(i < CONFIRMATION_TRIES)
                        await new Promise(resolve => setTimeout(resolve, CONFIRMATION_PAUSE_MS));
                }
            }

            return EscrowState.UNKNOWN;
        } finally {
            try {
                if(client.isConnected())
                    await client.disconnect();
            } catch(err) {
                //the connection is not used anymore
            }
        }
    }

    public async getCurrentEscrowCount(): Promise<number> {
        return await this.db.getCurrentEscrowCount();
    }

    public async getNextOrLastEscrowRelease(sort: number): Promise<number> {
        return await this.db.getNextOrLastEscrowRelease(sort);
    }


    escrowsSaved:number = 0;
    private async fetchEscrowsFromXrplAndInsertIntoDb(marker?: string): Promise<void> {
        try {
            let accObjectsRequest:AccountObjectsRequest = {
                command: 'account_objects',
                account: "rPEPPER7kfTD9w2To4CQk6UCfuHM9c6GDY",
                ledger_index: 'validated',
                limit: 1000,
                marker: marker,
                type: 'escrow'
            };

            let api:Client = this.mainnetNodes.client;

            if(!api.isConnected())
                await api.connect();

            let response = await api.request(accObjectsRequest);

            if(response && response.result && Array.isArray(response.result.account_objects)) {
                for(let i = 0; i < response.result.account_objects.length; i++) {
                    let escrow:Escrow = response.result.account_objects[i] as Escrow;

                    let requestTransaction:TxRequest = {
                        command: 'tx',
                        transaction: escrow.PreviousTxnID
                    };

                    let txResponse = await api.request(requestTransaction);

                    //api version 2: the transaction fields are in 'tx_json'
                    let transaction = txResponse && txResponse.result ? txResponse.result.tx_json : null;

                    if(transaction && txResponse.result.meta && typeof(txResponse.result.meta) == 'object' && transaction.TransactionType === 'EscrowCreate') {
                        // Successfully retrieved transaction
                        let transactionSequence = transaction.Sequence;
                        let transactionMemo = transaction.Memos;
                        let destTag = transaction.DestinationTag;

                        if(destTag && destTag > 1) {
                            console.log("Skipping escrow with destination tag: " + destTag + " | txHash: " + txResponse.result.hash);
                            continue;
                        }

                        let escrowToInsert:EscrowFinishDb = {
                            account: escrow.Account,
                            sequence: transactionSequence,
                            finishafter: new Date(rippleTimeToISOTime(escrow.FinishAfter)),
                            testnet: false
                        }

                        if(transactionMemo) {
                            escrowToInsert.account = escrowToInsert.account + "|" + JSON.stringify(transactionMemo);
                        }

                        await this.db.saveEscrow(escrowToInsert);
                        this.escrowsSaved++;

                        if(this.escrowsSaved % 100 === 0) {
                            console.log("Saved " + this.escrowsSaved + " escrows so far.");
                        }
                    }
                }

                if(response.result.marker) {
                    // There are more objects to fetch
                    marker = response.result.marker;
                    await this.fetchEscrowsFromXrplAndInsertIntoDb(marker);
                } else {
                    console.log("Finished fetching escrows from XRPL. Total saved: " + this.escrowsSaved);
                }
            }
        } catch(err) {
            console.log(err);
            console.log("Error fetching escrows from XRPL: " + JSON.stringify(err));
        }
    }
}
