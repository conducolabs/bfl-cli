import { BflClient, type BflClientOptions } from "@conducolabs/bfl-js";

export interface OutputStream {
    write(chunk: string): unknown;
    isTTY?: boolean;
}

/** Everything the CLI needs from its environment. Injected so commands can be tested in isolation. */
export interface CliContext {
    env: Record<string, string | undefined>;
    stdout: OutputStream;
    stderr: OutputStream;
    cwd: string;
    createClient: (options: BflClientOptions) => BflClient;
}

export function defaultContext(): CliContext {
    return {
        env: process.env,
        stdout: process.stdout,
        stderr: process.stderr,
        cwd: process.cwd(),
        createClient: (options) => new BflClient(options),
    };
}
