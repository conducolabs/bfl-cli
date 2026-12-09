#!/usr/bin/env node
import { run } from "./cli.js";

// Exit quietly when the output is piped into a command that closes early (e.g. `| head`).
for (const stream of [process.stdout, process.stderr]) {
    stream.on("error", (error: NodeJS.ErrnoException) => {
        if (error.code === "EPIPE") process.exit(process.exitCode ?? 0);
        throw error;
    });
}

process.exitCode = await run(process.argv);
