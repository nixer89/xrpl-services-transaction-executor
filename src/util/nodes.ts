//the nodes of one network. All jobs work with the current node; when it fails, the following jobs work with the next node of the list

const MAX_NODES:number = 10;

//comma separated list of node addresses, 'wss://' only. Returns the defaults when the value is not set, null when it is not valid
export function parseNodeList(value: string, defaults: string[]): string[] {
    if(value == null || value.trim().length == 0)
        return defaults.slice();

    let nodes:string[] = value.split(",").map(node => node.trim());

    if(nodes.length > MAX_NODES || !nodes.every(isValidNodeUrl))
        return null;

    //the same node twice is no second node
    if(new Set(nodes.map(node => node.toLowerCase())).size != nodes.length)
        return null;

    return nodes;
}

function isValidNodeUrl(node: string): boolean {
    if(!/^wss:\/\/[^\s,@]+$/i.test(node))
        return false;

    try {
        let url:URL = new URL(node);
        return url.protocol === 'wss:' && url.hostname.length > 0 && !url.username && !url.password;
    } catch(err) {
        return false;
    }
}

export class NodePool<C> {

    private index:number = 0;
    private currentClient:C;

    constructor(readonly network: string, readonly urls: string[], private createClient: (url: string) => C) {
        if(!urls || urls.length == 0)
            throw new Error("no node for " + network);

        this.currentClient = createClient(urls[0]);
    }

    //address of the current node
    get url(): string {
        return this.urls[this.index];
    }

    //connection to the current node
    get client(): C {
        return this.currentClient;
    }

    //the node which confirms what the current node reported: the next node of the list. With only one node it is the same node
    get confirmationUrl(): string {
        return this.urls[(this.index + 1) % this.urls.length];
    }

    //the node of 'failedClient' failed (connection problem, no answer in time): the following jobs work with the next node of the list,
    //over a new connection (with only one node: a new connection to the same node).
    //nothing happens when the jobs already work with another connection. Returns true when it switched
    switchToNextNode(failedClient: C): boolean {
        if(failedClient !== this.currentClient)
            return false;

        this.index = (this.index + 1) % this.urls.length;
        this.currentClient = this.createClient(this.urls[this.index]);

        return true;
    }
}
