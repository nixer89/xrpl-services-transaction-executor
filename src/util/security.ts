import * as crypto from 'crypto';

//constant time string comparison
export function safeEqual(a: any, b: any): boolean {
    if(typeof a !== 'string' || typeof b !== 'string' || a.length === 0 || b.length === 0)
        return false;

    const hashA = crypto.createHash('sha256').update(a).digest();
    const hashB = crypto.createHash('sha256').update(b).digest();

    return crypto.timingSafeEqual(hashA, hashB);
}

//onRequest hook: only a backend may call this service.
//a request with an 'Origin' header (browser) is rejected, and every route except 'GET /' needs the shared key in the 'x-executor-key' header
export function backendOnlyHook(apiKey: string) {
    return (request, reply, done) => {
        if(request.headers.origin)
            reply.code(500).send('Only calls from a backend are allowed');
        else if(isAliveRoute(request) || safeEqual(request.headers['x-executor-key'], apiKey))
            done();
        else
            reply.code(401).send('Unauthorized');
    };
}

function isAliveRoute(request: any): boolean {
    return request.method === 'GET' && typeof request.url === 'string' && request.url.split('?')[0] === '/';
}
