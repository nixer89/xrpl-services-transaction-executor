//removes line breaks / control characters and limits the length. Use it for every value in a log line which comes from a request or from the database,
//so nobody can write fake log lines (e.g. a fake 'ALERT')
export function clean(value: any, maxLength?: number): string {
    let text:string;

    try {
        text = typeof(value) === 'string' ? value : (value instanceof Error ? value.message : JSON.stringify(value));
    } catch(err) {
        text = "[not printable]";
    }

    if(typeof(text) !== 'string')
        text = text + "";

    text = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ');

    let limit:number = maxLength && maxLength > 0 ? maxLength : 300;

    return text.length > limit ? text.substring(0, limit) + "..." : text;
}

//something a human has to look at. One log line, the message starts with 'ALERT: '
export function alert(message: string): void {
    console.log("ALERT: " + clean(message, 1500));
}

//same as alert(), but written to the error log (stderr). Used when the service can not start
export function alertError(message: string): void {
    console.error("ALERT: " + clean(message, 1500));
}
