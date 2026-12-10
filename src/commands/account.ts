import { MODEL_IDS, MODELS } from "@conducolabs/bfl-js";
import type { Command } from "commander";
import type { CliContext } from "../context.js";
import { createClientFromOptions } from "../lib/client.js";
import { UsageError } from "../lib/errors.js";
import { describeInputs } from "../lib/input.js";
import { globalsOf, uiFor } from "./shared.js";

export function registerCredits(program: Command, context: CliContext): void {
    program
        .command("credits")
        .description("Show the credit balance of your account.")
        .action(async (_options: unknown, command: Command) => {
            const globals = globalsOf(command);
            const ui = uiFor(context, globals);
            const { credits } = await createClientFromOptions(context, globals, ui).credits();
            ui.data({ credits });
            ui.out(`${Number(credits.toFixed(2))} credits`);
        });
}

export function registerModels(program: Command, context: CliContext): void {
    program
        .command("models")
        .description("List all supported models and tools.")
        .option("--video", "only video models")
        .option("--image", "only image models")
        .action((options: { video?: boolean; image?: boolean }, command: Command) => {
            const ui = uiFor(context, globalsOf(command));
            const models = MODEL_IDS.map((id) => MODELS[id]).filter((model) =>
                (!options.video || model.output === "video") && (!options.image || model.output === "image"));

            ui.data(models.map((model) => ({ ...model, inputs: describeInputs(model.id) })));
            const width = Math.max(...models.map((model) => model.id.length));
            let family = "";
            for (const model of models) {
                if (model.family !== family) {
                    family = model.family;
                    ui.out(`\n${ui.bold(family)}`);
                }
                const tags = [model.beta ? "beta" : "", model.requiresFinetuneId ? "needs --finetune-id" : ""].filter(Boolean);
                ui.out(`  ${model.id.padEnd(width)}  ${ui.dim(model.output.padEnd(5))}  ${model.description}${tags.length ? ` ${ui.yellow(`[${tags.join(", ")}]`)}` : ""}`);
                if (model.mediaInput) ui.out(`  ${" ".repeat(width)}  ${ui.dim(`      --input → ${describeInputs(model.id)}`)}`);
            }
            ui.out();
        });
}

export function registerFinetunes(program: Command, context: CliContext): void {
    const finetunes = program
        .command("finetunes")
        .description("Manage your finetunes. Use them with `generate -m <model>-finetuned --finetune-id <id>`.");

    finetunes
        .command("list")
        .description("List your finetunes.")
        .action(async (_options: unknown, command: Command) => {
            const globals = globalsOf(command);
            const ui = uiFor(context, globals);
            const { finetunes: list } = await createClientFromOptions(context, globals, ui).finetunes.list();
            ui.data(list);
            if (list.length === 0) ui.info("No finetunes found.");
            list.forEach((item) => ui.out(typeof item === "string" ? item : JSON.stringify(item)));
        });

    finetunes
        .command("show")
        .description("Show training parameters and metadata of a finetune.")
        .argument("<finetune-id>")
        .action(async (finetuneId: string, _options: unknown, command: Command) => {
            const globals = globalsOf(command);
            const ui = uiFor(context, globals);
            const details = await createClientFromOptions(context, globals, ui).finetunes.get(finetuneId);
            ui.data(details);
            for (const [key, value] of Object.entries(details.finetune_details ?? {})) {
                ui.out(`${ui.bold(`${key}:`)} ${typeof value === "string" ? value : JSON.stringify(value)}`);
            }
        });

    finetunes
        .command("delete")
        .description("Delete a finetune permanently.")
        .argument("<finetune-id>")
        .option("-y, --yes", "confirm the deletion")
        .action(async (finetuneId: string, options: { yes?: boolean }, command: Command) => {
            if (!options.yes) throw new UsageError(`Deleting "${finetuneId}" cannot be undone. Repeat the command with --yes to confirm.`);
            const globals = globalsOf(command);
            const ui = uiFor(context, globals);
            const response = await createClientFromOptions(context, globals, ui).finetunes.delete(finetuneId);
            ui.data(response);
            ui.success(`Deleted finetune ${response.deleted_finetune_id ?? finetuneId}.`);
        });
}
