# xrpl-services-transaction-executor


Executes the `EscrowFinish` transactions of time-locked escrows which are registered in its database.

## Settings (environment variables)

| Setting | Required | Default | Meaning |
|---|---|---|---|
| `XRPL_ADDRESS` | yes | | Account which sends the `EscrowFinish` transactions |
| `XRPL_SECRET` | yes | | Seed of `XRPL_ADDRESS`, or of a regular key set on it |
| `EXECUTOR_API_KEY` | yes | | Shared key of the backend, at least 32 printable characters |
| `SERVER_HOST` | no | `127.0.0.1` | Address the api listens on |
| `SERVER_PORT` | no | `4021` | Port the api listens on |
| `MONGO_URL` | no | `mongodb://<DB_IP>:27017` | Database connection string |
| `DB_IP` | no | `127.0.0.1` | Database host, used when `MONGO_URL` is not set |
| `FASTIFY_LOG_FILE` | no | `/home/ubuntu/fastify-logs/fastify.log` | Log file of the api |
| `XRPL_NODES_MAINNET` | no | `wss://s2.ripple.com,wss://xrplcluster.com` | Mainnet nodes, comma separated, `wss://` only. The first one is used; when a node fails, the next jobs use the next one |
| `XRPL_NODES_TESTNET` | no | `wss://s.altnet.rippletest.net:51233,wss://testnet.xrpl-labs.com` | Testnet nodes, same format |
| `MAX_FAILED_ATTEMPTS` | no | `24` | A job is parked after this number of failed attempts. The first 3 attempts are made at every run (every 5 minutes), after that one per hour |
| `MAX_ERROR_ATTEMPTS` | no | `288` | A job is parked after this number of attempts which ended with an error from the node and without a validated result (connection problems and timeouts are not counted) |
| `MAX_FEE_DROPS` | no | `100000` | Highest fee in drops a transaction is signed with (100000 = 0.1 XRP). A transaction for which the node asks a higher fee is not signed |

## Release runs

A run starts every 5 minutes and executes the jobs whose release time has passed:

- All due mainnet jobs first, then at most 10 testnet jobs (those not tried for the longest time first).
- One transaction per job and run. A job with a failed attempt is tried at every run for its first 3 failed attempts, after that once per hour.
- Before a transaction, the node is asked whether the escrow still exists. An escrow which is already released (or cancelled) gets no transaction.
- A job is removed only when a second node (the next one of the list) confirms that the escrow is gone. Without this confirmation the job stays, and no transaction is sent for it as long as the node reports the escrow as gone.
- A job is parked after `MAX_FAILED_ATTEMPTS` failed attempts, or after `MAX_ERROR_ATTEMPTS` attempts with an error from the node. A parked job stays in the database and is executed again when it is added again through the api.

## Build and test

```
npm run build
npm test
```

## Duplicated jobs

The service keeps one record per job (account, sequence, testnet) with a unique index. The index can not be created while the database has duplicated jobs: the service then writes an `ALERT` line at start and keeps running without it. To remove the duplicates, make a database dump first, then:

```
node dist/scripts/removeDuplicateEscrows.js           # lists the duplicated jobs, changes nothing
node dist/scripts/removeDuplicateEscrows.js --apply   # keeps the oldest record of each job, deletes the others
```

The script uses the same database settings as the service. The index is created with the next start of the service.
