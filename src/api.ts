import { EscrowExecutor } from './escrowExecutor';
import { EscrowFinishDb } from './util/types';
import { isValidSequence, isValidXRPAddress, parseFinishAfter, parseJsonBody, parseSequenceParam, parseTestnetParam } from './util/validation';

require('log-timestamp');

export async function registerRoutes(fastify, opts) {

    let escrowExecutor:EscrowExecutor = new EscrowExecutor();
    await escrowExecutor.init();

    fastify.post('/api/v1/escrowFinish', async (request, reply) => {
        //console.log("post payload headers: " + JSON.stringify(request.headers));
        //console.log("post body escrowFinish: " + request.body);
        if(!request.body)
            return {success: false, error: true, message: "Please provide a body"};
        else {
            try {
                let parsedBody:any = parseJsonBody(request.body);

                if(!parsedBody || !parsedBody.account || !parsedBody.sequence || !parsedBody.finishafter || (!parsedBody.testnet && parsedBody.testnet != false))
                    return { success : false, error: true, message: "Post body incomplete. Please provide 'account', 'sequence', 'finishafter' and 'testnet' properties"};
                else if(!isValidXRPAddress(parsedBody.account))
                    return { success : false, error: true, message: "Invalid XRP Ledger account address. Can not accept your request."};
                else if(!isValidSequence(parsedBody.sequence))
                    return { success : false, error: true, message: "Invalid 'sequence'. It has to be a positive integer number. Can not accept your request."};
                else if(!parseFinishAfter(parsedBody.finishafter))
                    return { success : false, error: true, message: "Invalid 'finishafter'. It has to be a valid date, not before 2020. Can not accept your request."};
                else if(typeof parsedBody.testnet !== 'boolean')
                    return { success : false, error: true, message: "Invalid 'testnet'. It has to be true or false. Can not accept your request."};
                else {
                    //try parsing the user agent when unknown to determine if web or app
                    
                    let escrowFinish:EscrowFinishDb = {
                        account: parsedBody.account,
                        sequence: parsedBody.sequence,
                        finishafter: parseFinishAfter(parsedBody.finishafter),
                        testnet: parsedBody.testnet
                    };
                    
                    let result = await escrowExecutor.addNewEscrow(escrowFinish);
                    return { success: result.success, error: false }
                        
                }
            } catch (err) {
                console.log("ERROR: " + JSON.stringify(err));
                return { success : false, error: true, message: 'Something went wrong. Could not save Escrow.'};
            }
        }
    });

    fastify.delete('/api/v1/escrowFinish/:account/:sequence/:testnet', async (request, reply) => {
        //console.log("delete params: " + JSON.stringify(request.params));
        if(!request.params || !request.params.account || !request.params.sequence || !request.params.testnet) {
            return { success : false, error: true, message: "Params incomplete. Please provide at least 'account', 'sequence' and 'testnet' properties"};
        } else if(!isValidXRPAddress(request.params.account)) {
            return { success : false, error: true, message: "Invalid XRP Ledger account address. Can not accept your request."};
        } else if(parseSequenceParam(request.params.sequence) == null || parseTestnetParam(request.params.testnet) == null) {
            return { success : false, error: true, message: "Invalid params. 'sequence' has to be a positive integer number and 'testnet' has to be true or false."};
        } else {
            //console.log("go on and delete");
            try {
                let escrowToDelete:EscrowFinishDb = {
                    account: request.params.account,
                    sequence: parseSequenceParam(request.params.sequence),
                    finishafter: null,
                    testnet: parseTestnetParam(request.params.testnet)
                };

                let success:boolean = await escrowExecutor.deleteEscrow(escrowToDelete);
                return { success: success, error: false }
            } catch (err) {
                console.log("ERROR: " + JSON.stringify(err));
                return { success : false, error: true, message: 'Something went wrong. Could not delete Escrow'};
            }
        }
    });

    fastify.get('/api/v1/escrowFinish/exists/:account/:sequence/:testnet', async (request, reply) => {
        //console.log("delete params: " + JSON.stringify(request.params));
        if(!request.params || !request.params.account || !request.params.sequence || !request.params.testnet) {
            return { success : false, error: true, message: "Params incomplete. Please provide at least 'account', 'sequence' and 'testnet' properties"};
        } else if(!isValidXRPAddress(request.params.account)) {
            return { success : false, error: true, message: "Invalid XRP Ledger account address. Can not accept your request."};
        } else if(parseSequenceParam(request.params.sequence) == null || parseTestnetParam(request.params.testnet) == null) {
            return { success : false, error: true, message: "Invalid params. 'sequence' has to be a positive integer number and 'testnet' has to be true or false."};
        } else {
            //console.log("go on and delete");
            try {
                let escrowToFind:EscrowFinishDb = {
                    account: request.params.account,
                    sequence: parseSequenceParam(request.params.sequence),
                    finishafter: null,
                    testnet: parseTestnetParam(request.params.testnet)
                };

                let exsists:boolean = await escrowExecutor.escrowExists(escrowToFind);
                return { success: exsists, error: false }
            } catch(err) {
                console.log("ERROR: " + JSON.stringify(err));
                return { success : false, error: true, message: 'Escrow not found'};
            }
        }
    });

    fastify.post('/api/v1/escrows', async (request, reply) => {
        //console.log("body params escrow backend: " + request.body);
        if(!request.body) {
            reply.code(500).send('Please provide a body. Calls without body are not allowed.');
        } else {
            let parsedBody:any = parseJsonBody(request.body);
            if(!parsedBody || !parsedBody.account) {
                reply.code(500).send('Please provide a XRPL account. Calls without XRPL account are not allowed.');
            } else if(!isValidXRPAddress(parsedBody.account)) {
                //console.log("invalid account");
                reply.code(500).send('Invalid XRP Ledger account address. Can not accept your request.');
            } else if(parsedBody.testnet != null && typeof parsedBody.testnet !== 'boolean') {
                //only a boolean is used in the database query
                reply.code(400).send("Invalid 'testnet'. It has to be true or false. Can not accept your request.");
            } else if(parsedBody.testnet == null) {
                //no network given: there are no escrows without network (same response as before)
                return {
                    success: true,
                    escrows: [],
                    error: false
                };
            } else {
                //console.log("get that data!");
                try {
                    let escrows:EscrowFinishDb[] = await escrowExecutor.getEscrowsForAccount(parsedBody.account, parsedBody.testnet);
                    return {
                        success: true,
                        escrows: escrows,
                        error: false
                    };
                } catch(err) {
                    console.log("ERROR: " + JSON.stringify(err));
                    return { success : false, error: true, message: 'Something went wrong. Could not get Escrows.'};
                }
            }
        }
    });

    fastify.get('/api/v1/stats/currentCount', async (request, reply) => {
        //console.log("stats/currentCount");
        try {
            return escrowExecutor.getCurrentEscrowCount();
        } catch(err) {
            console.log("ERROR: " + JSON.stringify(err));
            return -1;
        }
    });

    fastify.get('/api/v1/stats/nextRelease', async (request, reply) => {
        //console.log("stats/currentCount");
        try {
            return escrowExecutor.getNextOrLastEscrowRelease(1);
        } catch(err) {
            console.log("ERROR: " + JSON.stringify(err));
            return -1;
        }
    });

    fastify.get('/api/v1/stats/lastRelease', async (request, reply) => {
        //console.log("stats/currentCount");
        try {
            return escrowExecutor.getNextOrLastEscrowRelease(-1);
        } catch(err) {
            console.log("ERROR: " + JSON.stringify(err));
            return -1;
        }
    });
}
