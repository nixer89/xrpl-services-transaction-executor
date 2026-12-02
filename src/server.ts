import * as apiRoute from './api';
import * as config from './util/config';
import { backendOnlyHook } from './util/security';

require('log-timestamp');

//do not start with an incomplete or unsafe configuration
const configErrors:string[] = config.validateConfig();

if(configErrors.length > 0) {
  configErrors.forEach(error => console.log("CONFIG ERROR: " + error));
  console.log("Server not started. Please fix the configuration (environment variables).");
  process.exit(1);
}

const fastify = require('fastify')({
  logger: {
    //level: 'warn',
    level: 'info',
    file: '/home/ubuntu/fastify-logs/fastify.log' // Will use pino.destination()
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
        console.log('Error starting server:', err)
      }

    } catch (err) {
      fastify.log.error(err);
      process.exit(1);
    }
}

console.log("running server");
start();