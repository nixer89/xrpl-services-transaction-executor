import { MongoClient, ObjectId } from 'mongodb';
import * as config from '../util/config';
import { DB_NAME, ESCROW_FINISH_COLLECTION } from '../db';
import { clean } from '../util/alert';

//lists the release jobs which are stored more than once (same account, sequence and testnet).
//with --apply it keeps the oldest record of each group and deletes the others.
//
//make a database dump first. Uses the same database settings as the service (MONGO_URL or DB_IP).
//after the duplicates are gone, the service creates its unique index with the next start.
//
//  node dist/scripts/removeDuplicateEscrows.js           list only, nothing is changed
//  node dist/scripts/removeDuplicateEscrows.js --apply   delete all records of each group except the oldest

const USAGE:string = "usage: node dist/scripts/removeDuplicateEscrows.js [--apply]";

async function main(): Promise<number> {
    let args:string[] = process.argv.slice(2);

    if(args.length > 1 || (args.length == 1 && args[0] !== '--apply')) {
        console.log(USAGE);
        return 2;
    }

    let apply:boolean = args.length == 1;
    let client:MongoClient = await MongoClient.connect(config.MONGO_URL);

    try {
        let collection = client.db(DB_NAME).collection(ESCROW_FINISH_COLLECTION);

        //sorted by _id first: the records of a group are in the order they were inserted, the first one is the oldest
        let groups:any[] = await collection.aggregate([
            { $sort: { _id: 1 } },
            { $group: { _id: { account: "$account", sequence: "$sequence", testnet: "$testnet" }, records: { $push: "$$ROOT" }, count: { $sum: 1 } } },
            { $match: { count: { $gt: 1 } } },
            { $sort: { "_id.account": 1, "_id.sequence": 1 } }
        ]).toArray();

        let idsToDelete:any[] = [];

        for(let group of groups) {
            console.log("account " + clean(group._id.account, 200) + " | sequence " + clean(group._id.sequence, 20) + " (" + typeof group._id.sequence + ") | testnet " + clean(group._id.testnet, 10) + ": " + group.count + " records");

            for(let i = 0; i < group.records.length; i++) {
                let record:any = group.records[i];
                let keep:boolean = i == 0;

                if(!keep)
                    idsToDelete.push(record._id);

                console.log("    " + (keep ? "keep  " : "delete") + " _id " + describeId(record._id) + " | finishafter " + describeDate(record.finishafter) + " | parked " + clean(record.parked === true, 10) + " | failedAttempts " + clean(record.failedAttempts != null ? record.failedAttempts : 0, 10));
            }

            if(!sameJobState(group.records))
                console.log("    NOTE: the records of this group differ in finishafter or parked. Check which one to keep before --apply.");
        }

        console.log(groups.length + " duplicated job(s), " + idsToDelete.length + " record(s) to delete.");

        if(!apply) {
            console.log("nothing changed. Run again with --apply (after a database dump) to delete them.");
            return 0;
        }

        if(idsToDelete.length == 0)
            return 0;

        let deleteResult = await collection.deleteMany({ _id: { $in: idsToDelete } });
        console.log(deleteResult.deletedCount + " record(s) deleted.");

        return deleteResult.deletedCount === idsToDelete.length ? 0 : 1;
    } finally {
        await client.close();
    }
}

function describeId(id: any): string {
    return id instanceof ObjectId ? id.toHexString() + " (created " + id.getTimestamp().toISOString() + ")" : clean(id, 100);
}

function describeDate(value: any): string {
    return value instanceof Date && !isNaN(value.getTime()) ? value.toISOString() : clean(value, 40);
}

function sameJobState(records: any[]): boolean {
    return records.every(record => describeDate(record.finishafter) === describeDate(records[0].finishafter) && (record.parked === true) === (records[0].parked === true));
}

main().then(exitCode => {
    process.exitCode = exitCode;
}).catch(err => {
    //only name and message, not the whole error object with the details of the connection
    console.log("error: " + (err && err.name ? err.name : "unknown error") + (err && err.message ? ": " + clean(err.message) : ""));
    process.exitCode = 1;
});
