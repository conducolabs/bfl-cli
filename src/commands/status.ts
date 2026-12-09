import path from "node:path";
import type { ResultResponse } from "@conducolabs/bfl-js";
import type { Command } from "commander";
import type { CliContext } from "../context.js";
import { createClientFromOptions } from "../lib/client.js";
import { collectOutputs, saveOutputs } from "../lib/output.js";
import { parsePositiveNumber } from "../lib/parsers.js";
import { globalsOf, uiFor } from "./shared.js";

interface StatusOptions {
    pollingUrl?: string;
    wait?: boolean;
    timeout: number;
    download?: boolean;
    output: string;
    filename?: string;
    overwrite?: boolean;
}

export function registerStatus(program: Command, context: CliContext): void {
    program
        .command("status")
        .description("Show the state of a task, optionally wait for it and download the result.")
        .argument("<task-id>", "id returned by `generate --no-wait`")
        .option("--polling-url <url>", "polling URL returned when the task was submitted")
        .option("-w, --wait", "wait until the task has finished")
        .option("--timeout <seconds>", "how long to wait", parsePositiveNumber, 900)
        .option("-d, --download", "download the result files when the task is ready")
        .option("-o, --output <dir>", "directory for downloaded files", ".")
        .option("--filename <name>", "base name of downloaded files (default: task id)")
        .option("--overwrite", "overwrite existing files")
        .action(async (taskId: string, options: StatusOptions, command: Command) => {
            const globals = globalsOf(command);
            const ui = uiFor(context, globals);
            const client = createClientFromOptions(context, globals, ui);
            const task = { id: taskId, polling_url: options.pollingUrl };

            const result: ResultResponse = options.wait
                ? await client.waitForResult(task, { timeoutMs: options.timeout * 1000, onProgress: (update) => ui.progress(update) })
                : await client.getResult(task);
            ui.clearProgress();

            const files = options.download && result.status === "Ready"
                ? await saveOutputs(client, result, {
                    dir: path.resolve(context.cwd, options.output),
                    basename: options.filename ?? result.id,
                    overwrite: Boolean(options.overwrite),
                })
                : undefined;

            ui.data(files ? { ...result, files } : result);
            printResult(ui, result);
            files?.forEach((file) => ui.out(`${ui.dim("saved:")} ${file}`));
        });
}

function printResult(ui: ReturnType<typeof uiFor>, result: ResultResponse): void {
    const color = result.status === "Ready" ? ui.green : ["Pending", "Reasoning", "Generating"].includes(result.status) ? ui.yellow : ui.red;
    ui.out(`${ui.bold("Task:")}   ${result.id}`);
    ui.out(`${ui.bold("Status:")} ${color(result.status)}${typeof result.progress === "number" ? ` (${Math.round(result.progress * 100)}%)` : ""}`);
    if (typeof result.cost === "number") ui.out(`${ui.bold("Cost:")}   ${result.cost} credits`);
    const reasons = result.details?.["Moderation Reasons"];
    if (Array.isArray(reasons) && reasons.length > 0) ui.out(`${ui.bold("Reasons:")} ${reasons.join(", ")}`);
    const error = result.details?.error;
    if (typeof error === "string") ui.out(`${ui.bold("Error:")}  ${error}`);
    for (const output of collectOutputs(result)) ui.out(`${ui.bold(output.kind === "draft_cache" ? "Draft:" : "URL:")}    ${output.url}`);
}
