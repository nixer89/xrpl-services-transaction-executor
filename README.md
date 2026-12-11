# xrpl-services-transaction-executor


Executes the `EscrowFinish` transactions of time-locked escrows on Xahau which are registered in its database.

## Settings (environment variables)

| Setting | Required | Default | Meaning |
|---|---|---|---|
| `XRPL_ADDRESS` | yes | | Account which sends the `EscrowFinish` transactions |
| `XRPL_SECRET` | yes | | Seed of `XRPL_ADDRESS`, or of a regular key set on it |
| `EXECUTOR_API_KEY` | yes | | Shared key of the backend, at least 32 printable characters |
| `SERVER_HOST` | no | `127.0.0.1` | Address the api listens on |
| `SERVER_PORT` | no | `4421` | Port the api listens on |
| `MONGO_URL` | no | `mongodb://<DB_IP>:27017` | Database connection string |
| `DB_IP` | no | `127.0.0.1` | Database host, used when `MONGO_URL` is not set |
| `FASTIFY_LOG_FILE` | no | `/home/ubuntu/fastify-logs/fastify.log` | Log file of the api |
| `MAX_FAILED_ATTEMPTS` | no | `288` | A job is parked after this number of failed attempts |
| `MAX_FEE_DROPS` | no | `100000` | Highest fee in drops a transaction is signed with (100000 = 0.1 XAH). A transaction for which the node asks a higher fee is not signed |

## Build and test

```
npm run build
npm test
```
