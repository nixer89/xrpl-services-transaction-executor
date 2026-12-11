import { MongoClient, Collection, DeleteResult } from 'mongodb';
import { EscrowFinishDb } from './util/types';
import * as config from './util/config';
import { isValidEscrowKey } from './util/validation';
import { alert, clean } from './util/alert';

require('log-timestamp');

//database and collection of the release jobs
export const DB_NAME:string = 'XahauTransactionExecutor';
export const ESCROW_FINISH_COLLECTION:string = 'EscrowFinish';

export class DB {

    escrowFinishCollection:Collection<EscrowFinishDb> = null;

    async initDb(from: string): Promise<void> {
        console.log("init mongodb from: " + from);
        this.escrowFinishCollection = await this.getNewDbModel(ESCROW_FINISH_COLLECTION);

        //never continue without a database
        if(!this.escrowFinishCollection)
            throw new Error("Connection to MongoDB could not be established");
        
        return Promise.resolve();
    }

    async saveEscrow(escrow: EscrowFinishDb): Promise<any> {
        console.log("[DB]: saveEscrow:" + " escrow: " + JSON.stringify(escrow));

        if(!escrow || !isValidEscrowKey(escrow.account, escrow.sequence, escrow.testnet)) {
            refuseInvalidKey("saveEscrow");
            return null;
        }

        try {
            let filter:any = {account: escrow.account, sequence: escrow.sequence, testnet: escrow.testnet};

            //one atomic operation: the job is inserted only when it is not there yet, so two calls at the same moment can not both insert it.
            //the result is the job as it was before, null when it was inserted now
            let existingEscrow:EscrowFinishDb = await this.escrowFinishCollection.findOneAndUpdate(filter, {$setOnInsert: {finishafter: escrow.finishafter}}, {upsert: true, returnDocument: 'before'});

            if(!existingEscrow) {
                return {success: true};
            } else if(existingEscrow.parked === true) {
                //the escrow was parked after too many failed attempts. Adding it again puts it back into the execution, with a new counter
                let updateResult = await this.escrowFinishCollection.updateMany(filter, {$unset: {parked: "", parkedAt: "", failedAttempts: "", lastResult: "", errorAttempts: "", lastError: "", lastAttemptAt: ""}});
                let rearmed:boolean = updateResult && updateResult.matchedCount >= 1;

                console.log("escrow already in the system and parked. " + (rearmed ? "It is executed again with the next run." : "It could NOT be put back into the execution."));
                return {success: rearmed};
            } else {
                console.log("escrow already in the system!");
                return {success: true}; //Escrow already in system
            }
        } catch(err) {
            console.log("[DB]: error saveEscrow");
            console.log(JSON.stringify(err));
            return null;
        }
    }

    async escrowExists(escrow: EscrowFinishDb): Promise<boolean> {
        if(!escrow || !isValidEscrowKey(escrow.account, escrow.sequence, escrow.testnet)) {
            refuseInvalidKey("escrowExists");
            return false;
        }

        try {
            //console.log("[DB]: getEscrow: " + JSON.stringify(escrow));
            let mongoResult:EscrowFinishDb = await this.escrowFinishCollection.findOne({account: escrow.account, sequence: escrow.sequence, testnet: escrow.testnet});

            if(mongoResult && mongoResult.account == escrow.account && mongoResult.sequence == escrow.sequence && mongoResult.testnet == escrow.testnet)
                return Promise.resolve(true);
            else return Promise.resolve(false);
        } catch(err) {
            console.log("[DB]: error getEscrow");
            console.log(JSON.stringify(err));
            return Promise.resolve(false);
        }
    }

    async getEscrowFinishByAccount(account: string, testnet: boolean, xahau?: boolean): Promise<EscrowFinishDb[]> {
        if(typeof account !== 'string' || typeof testnet !== 'boolean') {
            refuseInvalidKey("getEscrowFinishByAccount");
            return null;
        }

        try {
            //console.log("[DB]: getEscrowFinishByAccount: account: " + account);
            //the fields which are only used by the executor are not part of the api response
            let mongoResult:EscrowFinishDb[] = await this.escrowFinishCollection.find({account: account, testnet: testnet}, {projection: {failedAttempts: 0, lastResult: 0, errorAttempts: 0, lastError: 0, lastAttemptAt: 0, parked: 0, parkedAt: 0}}).sort({finishafter: -1}).toArray();

            if(mongoResult)
                return mongoResult;
            else
                return null;
        } catch(err) {
            console.log("[DB]: error getEscrowFinishByAccount");
            console.log(JSON.stringify(err));
            return null;
        }
    }

    async getEscrowFinishByDates(startDate:Date, endDate:Date): Promise<EscrowFinishDb[]> {
        try {
            //console.log("[DB]: getEscrowFinishByDates: startDate: " + startDate.toLocaleString() + " endDate: " + endDate.toLocaleString());
            //parked escrows are not executed anymore
            let mongoResult:EscrowFinishDb[] = await this.escrowFinishCollection.find({$and: [ {finishafter: {$gte: startDate}}, {finishafter: {$lt: endDate}}, {parked: {$ne: true}}]}).sort({finishafter: -1}).toArray();

            if(mongoResult)
                return mongoResult;
            else
                return null;
        } catch(err) {
            console.log("[DB]: error getEscrowFinishByDates");
            console.log(JSON.stringify(err));
            return null;
        }
    }

    async deleteEscrowFinish(account: string, sequence: number, testnet: boolean): Promise<boolean> {
        if(!isValidEscrowKey(account, sequence, testnet)) {
            refuseInvalidKey("deleteEscrowFinish");
            return false;
        }

        console.log("[DB]: deleteEscrowFinish: account: " + account + " and sequence: " + sequence + " and testnet: " + testnet);
        try {
            let deleteResult:DeleteResult = await this.escrowFinishCollection.deleteMany({account: account, sequence: sequence, testnet: testnet});
            console.log("deleteResult: " + JSON.stringify(deleteResult));
            return deleteResult && deleteResult.deletedCount >= 1;
        } catch(err) {
            console.log("[DB]: error deleteEscrowFinish");
            console.log(JSON.stringify(err));
            return false;
        }
    }

    //stores the number of failed attempts, the last transaction result and the time of the attempt. 'park' takes the escrow out of the execution
    async setFailedAttempts(account: string, sequence: number, testnet: boolean, failedAttempts: number, lastResult: string, park: boolean, attemptAt: Date): Promise<boolean> {
        if(!isValidEscrowKey(account, sequence, testnet)) {
            refuseInvalidKey("setFailedAttempts");
            return false;
        }

        try {
            let fieldsToSet:any = {failedAttempts: failedAttempts, lastResult: lastResult, lastAttemptAt: attemptAt};

            if(park) {
                fieldsToSet.parked = true;
                fieldsToSet.parkedAt = new Date();
            }

            let updateResult = await this.escrowFinishCollection.updateMany({account: account, sequence: sequence, testnet: testnet}, {$set: fieldsToSet});
            return updateResult && updateResult.matchedCount >= 1;
        } catch(err) {
            console.log("[DB]: error setFailedAttempts");
            console.log(JSON.stringify(err));
            return false;
        }
    }

    //stores the number of attempts which ended with an error from the node, the last error and the time of the attempt. 'park' takes the escrow out of the execution
    async setErrorAttempts(account: string, sequence: number, testnet: boolean, errorAttempts: number, lastError: string, park: boolean, attemptAt: Date): Promise<boolean> {
        if(!isValidEscrowKey(account, sequence, testnet)) {
            refuseInvalidKey("setErrorAttempts");
            return false;
        }

        try {
            let fieldsToSet:any = {errorAttempts: errorAttempts, lastError: lastError, lastAttemptAt: attemptAt};

            if(park) {
                fieldsToSet.parked = true;
                fieldsToSet.parkedAt = new Date();
            }

            let updateResult = await this.escrowFinishCollection.updateMany({account: account, sequence: sequence, testnet: testnet}, {$set: fieldsToSet});
            return updateResult && updateResult.matchedCount >= 1;
        } catch(err) {
            console.log("[DB]: error setErrorAttempts");
            console.log(JSON.stringify(err));
            return false;
        }
    }

    async getNextOrLastEscrowRelease(sort: number): Promise<number> {
        try {
            //console.log("[DB]: getNextOrLastEscrowRelease");
            //only the first escrow in the sort order is needed. parked escrows have no release
            let mongoResult:EscrowFinishDb[] = await this.escrowFinishCollection.find({parked: {$ne: true}}).sort({finishafter: sort < 0 ? -1 : 1}).limit(1).toArray();

            //console.log("result: " + JSON.stringify(mongoResult));
            if(mongoResult && mongoResult.length > 0)
                return mongoResult[0].finishafter.getTime();
            else
                return -1;
        } catch(err) {
            console.log("[DB]: error getNextOrLastEscrowRelease");
            console.log(JSON.stringify(err));
            return -1;
        }
    }

    async getCurrentEscrowCount(): Promise<number> {
        try {
            //console.log("[DB]: getCurrentEscrowCount");
            return this.escrowFinishCollection.countDocuments();
        } catch(err) {
            console.log("[DB]: error getCurrentEscrowCount");
            console.log(JSON.stringify(err));
            return -1;
        }
    }

    async getNewDbModel(collectionName: string): Promise<Collection<any>> {
        try {
            console.log("[DB]: connecting to mongo db with collection: " + collectionName +" and an schema");
            let connection:MongoClient = await MongoClient.connect(config.MONGO_URL);
            connection.on('error', ()=>{ console.log("[DB]: Connection to MongoDB could NOT be established") });
        
            if(connection) {
                let existingCollections:Collection<any>[] = await connection.db(DB_NAME).collections();
                //create collection if not exists
                if(existingCollections.filter(collection => collection.collectionName === collectionName).length == 0)
                    await connection.db(DB_NAME).createCollection(collectionName);

                return connection.db(DB_NAME).collection(collectionName);
            }
            else
                return null;
        } catch(err) {
            //only name and message are printed, not the whole error object with the details of the connection
            console.log("[DB]: error connecting to MongoDB: " + (err && err.name ? err.name : "unknown error") + (err && err.message ? ": " + err.message : ""));
            return null;
        }
    }

    async ensureIndexes(): Promise<void> {
        try {
            console.log("ensureIndexes");
            //existing indexes are kept. createIndex does nothing when the index is already there
            await this.escrowFinishCollection.createIndex({account: -1});
            await this.escrowFinishCollection.createIndex({finishafter: -1});
            await this.escrowFinishCollection.createIndex({account: 1, sequence: 1, testnet: 1});

        } catch(err) {
            console.log("ERR creating indexes");
            console.log(JSON.stringify(err));
        }

        try {
            //one record per job (account, sequence, testnet). The keys are in a different order than in the index above on purpose:
            //an index with the same keys can not be created a second time as unique one.
            //it can not be created while the database has duplicated jobs: the service keeps running without it and tries again with the next start
            await this.escrowFinishCollection.createIndex({testnet: 1, account: 1, sequence: 1}, {unique: true});
        } catch(err) {
            let duplicates:boolean = err && err.code === 11000;

            alert("the unique index on account, sequence and testnet could not be created" + (duplicates ? " because the database has duplicated jobs (remove them with dist/scripts/removeDuplicateEscrows.js after a database dump)" : "") + ": " + clean(err && err.message ? err.message : err, 300) + ". The service keeps running without this index.");
        }
    }
}

//the values of a database filter have to be plain values (see isValidEscrowKey). Anything else is refused and the database is not called
function refuseInvalidKey(operation: string): void {
    console.log("[DB]: " + operation + " refused: account, sequence or testnet is missing or has an invalid type");
}
