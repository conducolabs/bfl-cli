import path from "node:path";
import { isModelId, MODELS, type ModelId, type SubmitResponse } from "@conducolabs/bfl-js";
import type { Command } from "commander";
import type { CliContext } from "../context.js";
import { createClientFromOptions } from "../lib/client.js";
import { UsageError } from "../lib/errors.js";
import { loadConfig, mapInputs, parseParam } from "../lib/input.js";
import { collectOutputs, saveOutputs } from "../lib/output.js";
import { collect, parseInteger, parseNonNegativeNumber, parsePositiveNumber } from "../lib/parsers.js";
import { globalsOf, uiFor } from "./shared.js";

interface GenerateOptions {
    model?: string;
    prompt?: string;
    input?: string[];
    width?: number;
    height?: number;
    aspectRatio?: string;
    seed?: number;
    outputFormat?: string;
    safetyTolerance?: number;
    finetuneId?: string;
    finetuneStrength?: number;
    param?: string[];
    config?: string;
    output: string;
    filename?: string;
    overwrite?: boolean;
    wait: boolean;
    download: boolean;
    webhookUrl?: string;
    webhookSecret?: string;
    timeout: number;
}

export function registerGenerate(program: Command, context: CliContext): void {
    program
        .command("generate")
        .alias("gen")
        .description("Generate or edit an image or video and save the result.")
        .requiredOption("-m, --model <model>", "model or tool, see `bfl-cli models`")
        .option("-p, --prompt <text>", "prompt or edit instruction")
        .option("-i, --input <file|url>", "input image/video (repeatable); local files are uploaded as base64", collect)
        .option("--width <pixels>", "output width", parseInteger)
        .option("--height <pixels>", "output height", parseInteger)
        .option("--aspect-ratio <ratio>", "aspect ratio, e.g. 16:9")
        .option("--seed <number>", "seed for reproducible results", parseInteger)
        .option("--output-format <format>", "jpeg, png or webp (depends on the model)")
        .option("--safety-tolerance <level>", "moderation tolerance, 0 = strictest", parseInteger)
        .option("--finetune-id <id>", "finetune/LoRA for the *-finetuned models (own name or <org-id>/<name>)")
        .option("--finetune-strength <0-2>", "how strongly the finetune is applied", parseNonNegativeNumber)
        .option("--param <key=value>", "any other request parameter (repeatable); JSON values are parsed, @file loads a file", collect)
        .option("-c, --config <file>", "JSON file with request parameters")
        .option("-o, --output <dir>", "directory for the result files", ".")
        .option("--filename <name>", "base name of the result files (default: task id)")
        .option("--overwrite", "overwrite existing files instead of adding a suffix")
        .option("--no-wait", "only submit the task and print its id")
        .option("--no-download", "wait for the result but only print its URL")
        .option("--webhook-url <url>", "deliver the result to a webhook instead of waiting (implies --no-wait)")
        .option("--webhook-secret <secret>", "secret sent back in the X-Webhook-Secret header")
        .option("--timeout <seconds>", "how long to wait for the result", parsePositiveNumber, 900)
        .addHelpText("after", `
Examples:
  $ bfl-cli generate -m flux-2-pro -p "A lighthouse at dusk, cinematic" --width 1440 --height 816
  $ bfl-cli generate -m flux-2-pro -p "Make the sky stormy" -i photo.jpg -o out/
  $ bfl-cli generate -m flux-pro-1.0-fill -p "A red door" -i house.png -i mask.png
  $ bfl-cli generate -m flux-3.1-image -p "Poster" --param resolution=4k --param mode=fast
  $ bfl-cli generate -m flux-3-video -p "Waves at sunrise" --param duration=8
  $ bfl-cli generate -m flux-2-klein-9b-kv-finetuned --finetune-id my-lora -p "ohwx portrait"`)
        .action(async (options: GenerateOptions, command: Command) => {
            await runGenerate(context, options, command);
        });
}

async function runGenerate(context: CliContext, options: GenerateOptions, command: Command): Promise<void> {
    const globals = globalsOf(command);
    const ui = uiFor(context, globals);

    const model = options.model ?? "";
    if (!isModelId(model)) {
        throw new UsageError(`Unknown model "${model}". Run \`bfl-cli models\` to list all models.`);
    }
    const info = MODELS[model];
    if (options.webhookUrl && !info.supportsWebhook) {
        throw new UsageError(`${model} does not support webhooks.`);
    }

    const input = await buildInput(context, model, options);
    const client = createClientFromOptions(context, globals, ui);

    if (info.beta) ui.warn(`${model} is in public beta: parameters and pricing may still change.`);
    ui.info(`${ui.dim("Submitting to")} ${info.name}${ui.dim("…")}`);
    const task: SubmitResponse = await client.submit(model, input as never);

    if (!options.wait || options.webhookUrl) {
        printSubmitted(ui, task);
        return;
    }

    const result = await client.waitForResult(task, {
        timeoutMs: options.timeout * 1000,
        onProgress: (update) => ui.progress(update),
    });
    ui.clearProgress();
    const cost = typeof result.cost === "number" ? result.cost : "cost" in task ? task.cost : undefined;

    if (!options.download) {
        const urls = collectOutputs(result).map((output) => output.url);
        ui.data({ id: result.id, status: result.status, cost, urls, result: result.result });
        ui.success(`Done${formatCost(cost)}. Result URLs expire soon:`);
        urls.forEach((url) => ui.out(url));
        return;
    }

    const files = await saveOutputs(client, result, {
        dir: path.resolve(context.cwd, options.output),
        basename: options.filename ?? result.id,
        overwrite: Boolean(options.overwrite),
    });
    ui.data({ id: result.id, status: result.status, cost, files, result: result.result });
    ui.success(`Done${formatCost(cost)}. Saved ${files.length} file${files.length === 1 ? "" : "s"}:`);
    files.forEach((file) => ui.out(file));
}

/** Combines --config, shortcut options, --param and --input into the request body. Later sources win. */
export async function buildInput(context: CliContext, model: ModelId, options: GenerateOptions): Promise<Record<string, unknown>> {
    const input: Record<string, unknown> = options.config ? await loadConfig(options.config, context.cwd) : {};

    const shortcuts: Record<string, unknown> = {
        prompt: options.prompt,
        width: options.width,
        height: options.height,
        aspect_ratio: options.aspectRatio,
        seed: options.seed,
        output_format: options.outputFormat,
        safety_tolerance: options.safetyTolerance,
        finetune_id: options.finetuneId,
        finetune_strength: options.finetuneStrength,
        webhook_url: options.webhookUrl,
        webhook_secret: options.webhookSecret,
    };
    for (const [key, value] of Object.entries(shortcuts)) {
        if (value !== undefined) input[key] = value;
    }

    for (const raw of options.param ?? []) {
        const [key, value] = await parseParam(raw, context.cwd);
        input[key] = value;
    }

    Object.assign(input, await mapInputs(model, options.input ?? [], context.cwd));

    if (model === "flux-3-video" && input.mode === undefined) {
        input.mode = Array.isArray(input.keyframes) || typeof input.keyframes === "string" ? "i2v" : "t2v";
    }
    if (MODELS[model].requiresFinetuneId && (typeof input.finetune_id !== "string" || input.finetune_id.trim() === "")) {
        throw new UsageError(`${model} requires --finetune-id. List your finetunes with \`bfl-cli finetunes list\`.`);
    }
    const needsPrompt = MODELS[model].promptRequired && !(model === "flux-3-video" && input.mode === "draft_enhance");
    if (needsPrompt && (typeof input.prompt !== "string" || input.prompt.trim() === "")) {
        throw new UsageError(`${model} requires a prompt (--prompt).`);
    }
    return input;
}

function printSubmitted(ui: ReturnType<typeof uiFor>, task: SubmitResponse): void {
    ui.data(task);
    if ("polling_url" in task) {
        ui.success(`Task submitted${formatCost(task.cost)}. Check it with: bfl-cli status ${task.id} --wait`);
    } else {
        ui.success(`Task submitted${formatCost(task.cost)}. The result will be sent to ${task.webhook_url}.`);
    }
    ui.out(task.id);
}

function formatCost(cost: number | null | undefined): string {
    return typeof cost === "number" ? ` (${Number(cost.toFixed(3))} credits)` : "";
}
