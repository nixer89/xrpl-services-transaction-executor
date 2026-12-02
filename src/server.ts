import * as apiRoute from './api';
import * as config from './util/config';
import { backendOnlyHook } from './util/security';
import { alertError } from './util/alert';

require('log-timestamp');

//do not start with an incomplete or unsafe configuration
const configErrors:string[] = config.validateConfig();

if(configErrors.length > 0) {
  configErrors.forEach(error => alertError("CONFIG ERROR: " + error));
  alertError("Server not started. Please fix the configuration (environment variables).");
  process.exit(1);
}

const fastify = require('fastify')({
  //the routes are registered after the database is connected. Wait longer than the database driver does (30 seconds) to get its error message
  pluginTimeout: 60000,
  logger: {
    //level: 'warn',
    level: 'info',
    file: config.FASTIFY_LOG_FILE // Will use pino.destination()
  }
});

console.log("adding some security headers");
fastify.register(require('@fastify/helmet'));

// Run the server!
const start = async () => {

    console.log("starting server");
    try {

      //no calls from browsers, and every route except 'GET /' needs the shared key
      fastify.addHook('onRequest', backendOnlyHook(config.EXECUTOR_API_KEY));

      console.log("declaring 200er reponse")
      fastify.get('/', async (request, reply) => {
        reply.code(200).send('I am alive!'); 
      });

      console.log("declaring routes");
      await fastify.register(await apiRoute.registerRoutes);
      console.log("finished declaring routes");

      try {
        await fastify.listen({port: config.SERVER_PORT, host: config.SERVER_HOST});

        console.log("http://" + config.SERVER_HOST + ":" + config.SERVER_PORT + "/");

        fastify.ready(err => {
          if (err) throw err
      });
      } catch(err) {
        //the scheduler is already running at this point. Without the api nobody can add or remove jobs and nobody would notice it -> stop the whole process
        alertError("Server not started, could not listen on " + config.SERVER_HOST + ":" + config.SERVER_PORT + ": " + (err && err.message ? err.message : err));
        fastify.log.error(err);
        exitWithError();
      }

    } catch (err) {
      alertError("Server not started: " + (err && err.message ? err.message : err));
      fastify.log.error(err);
      exitWithError();
    }
}

//ends the process with an error code. The logger opens and writes its file asynchronously (an exit before that fails with
//'sonic boom is not ready yet'): give it the time for that before the process ends
function exitWithError(): void {
  setTimeout(() => process.exit(1), 500);
}

console.log("running server");
start();