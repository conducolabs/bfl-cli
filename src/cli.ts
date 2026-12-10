import { Command, CommanderError, Option } from "commander";
import { registerCredits, registerFinetunes, registerModels } from "./commands/account.js";
import { registerGenerate } from "./commands/generate.js";
import { registerStatus } from "./commands/status.js";
import { defaultContext, type CliContext } from "./context.js";
import { ExitCode, formatError } from "./lib/errors.js";
import { Ui } from "./lib/ui.js";
import { VERSION } from "./version.js";

export function createProgram(context: CliContext): Command {
    const program = new Command()
        .name("bfl-cli")
        .description("Generate and edit images and videos with the Black Forest Labs (FLUX) API.")
        .version(VERSION, "-v, --version")
        .option("--api-key <key>", "API key (prefer the BFL_API_KEY environment variable)")
        .addOption(new Option("--region <region>", "API region (default: global, or BFL_REGION)").choices(["global", "eu", "us"]))
        .option("--base-url <url>", "custom API base URL (or BFL_BASE_URL)")
        .option("--json", "print machine-readable JSON to stdout")
        .option("-q, --quiet", "hide progress and status messages")
        .option("--no-color", "disable colored output")
        .showHelpAfterError("(run with --help for usage)")
        .exitOverride()
        .configureOutput({
            writeOut: (text) => context.stdout.write(text),
            writeErr: (text) => context.stderr.write(text),
        })
        .addHelpText("after", `
Authentication:
  Create an API key at https://dashboard.bfl.ai and export it:
    $ export BFL_API_KEY="bfl_..."

Exit codes:
  0 success · 1 API or network error · 2 invalid usage · 3 task failed or moderated · 4 timeout`);

    registerGenerate(program, context);
    registerStatus(program, context);
    registerModels(program, context);
    registerCredits(program, context);
    registerFinetunes(program, context);

    // Subcommands inherit the error handling of the root program.
    for (const command of program.commands) {
        command.exitOverride().configureOutput(program.configureOutput()).showHelpAfterError("(run with --help for usage)");
        for (const sub of command.commands) sub.exitOverride().configureOutput(program.configureOutput());
    }
    return program;
}

/** Runs the CLI and resolves with the process exit code. */
export async function run(argv: string[], context: CliContext = defaultContext()): Promise<number> {
    const program = createProgram(context);
    try {
        await program.parseAsync(argv);
        return ExitCode.Success;
    } catch (error) {
        if (error instanceof CommanderError) {
            // Help and version output, or a usage error commander has already printed.
            return error.exitCode === 0 ? ExitCode.Success : ExitCode.Usage;
        }
        const ui = new Ui(context, { json: false, quiet: false, color: argv.includes("--no-color") ? false : undefined });
        const { message, hint, exitCode } = formatError(error);
        ui.error(message, hint);
        return exitCode;
    }
}
