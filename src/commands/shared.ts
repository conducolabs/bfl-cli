import type { Command } from "commander";
import type { CliContext } from "../context.js";
import type { GlobalOptions } from "../lib/client.js";
import { Ui } from "../lib/ui.js";

export function globalsOf(command: Command): GlobalOptions {
    return command.optsWithGlobals<GlobalOptions>();
}

export function uiFor(context: CliContext, globals: GlobalOptions): Ui {
    return new Ui(context, {
        json: Boolean(globals.json),
        quiet: Boolean(globals.quiet),
        color: globals.color === false ? false : undefined,
    });
}
