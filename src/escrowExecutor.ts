import * as scheduler from 'node-schedule';
import { Client, EscrowFinish, Wallet } from 'xahau';
import { DB } from './db';
import * as config from './util/config';
import { EscrowFinishDb } from './util/types';
import { getValidatedTransactionResult } from './util/transaction';

require('log-timestamp');

export class EscrowExecutor {

    server:string = 'wss://xahau.network';
    server_test:string ='wss://xahau-test.net';
    xrpl_address:string = config.XRPL_ADDRESS;

    api:Client;
    api_test:Client;
    db:DB = new DB();
    wallet:Wallet;

    public async init() {

        this.wallet = this.createWallet();
    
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
            return Wallet.fromSeed(config.XRPL_SECRET);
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
        //load escrows which had to be executed within the last our and execute them now
        let startDate:Date = new Date(0);

        let endDate:Date = new Date();
        endDate.setMinutes(endDate.getMinutes()-5);

        let escrows:EscrowFinishDb[] = await this.db.getEscrowFinishByDates(startDate, endDate);

        for(let i = 0; i < escrows.length; i++) {
            let success = await this.executeEscrowFinish(escrows[i]);
            if(success)
                await this.db.deleteEscrowFinish(escrows[i].account, escrows[i].sequence, escrows[i].testnet);
        }

        return Promise.resolve();
    }

    private async executeEscrowFinish(escrow: EscrowFinishDb, retry?: boolean): Promise<boolean> {
        try {
            console.log("preparing escrow: " + JSON.stringify(escrow));

            let apiToUse:Client = !escrow.testnet ? this.api : this.api_test;

            if(!apiToUse.isConnected())
                await apiToUse.connect();
            
            let escrowFinish:EscrowFinish = {
                Account: this.xrpl_address,
                OfferSequence: escrow.sequence,
                Owner: escrow.account,
                TransactionType: 'EscrowFinish',
                NetworkID: escrow.testnet ? 21338 : 21337
            }

            console.log("submitting escrowFinish transaction")
            let result = await apiToUse.submitAndWait(escrowFinish, {autofill: true, wallet: this.wallet});
            console.log("submitting result: " + JSON.stringify(result));

            if(apiToUse.isConnected)
                await apiToUse.disconnect();
                
            //only a validated transaction with a readable result code counts. Everything else is handled as 'not successful'
            let transactionResult:string = getValidatedTransactionResult(result);

            if("tesSUCCESS" === transactionResult) {
                return Promise.resolve(true);
            } else if("tecNO_TARGET" === transactionResult || "tecNO_PERMISSION" === transactionResult) {
                //escrow does not exist anymore or cannot be finished (has condition or can only be cancelled)
                return Promise.resolve(true);
            }
            else if(!retry)
                return this.executeEscrowFinish(escrow, true);
            else
                return Promise.resolve(false);
        } catch(err) {
            console.log(err);
            return Promise.resolve(false);
        }
    }

    public getCurrentEscrowCount(): Promise<number> {
        return this.db.getCurrentEscrowCount();
    }

    public getNextOrLastEscrowRelease(sort: number): Promise<number> {
        return this.db.getNextOrLastEscrowRelease(sort);
    }
}
