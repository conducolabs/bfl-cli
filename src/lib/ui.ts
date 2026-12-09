import type { ResultResponse } from "@conducolabs/bfl-js";
import type { CliContext, OutputStream } from "../context.js";

export interface UiOptions {
    json: boolean;
    quiet: boolean;
    color?: boolean;
}

type Style = (text: string) => string;

/** Output helpers: results go to stdout, progress and diagnostics to stderr. */
export class Ui {
    readonly json: boolean;
    readonly quiet: boolean;
    readonly green: Style;
    readonly red: Style;
    readonly yellow: Style;
    readonly dim: Style;
    readonly bold: Style;

    private readonly stdout: OutputStream;
    private readonly stderr: OutputStream;
    private readonly interactive: boolean;
    private progressVisible = false;
    private lastStatus: string | undefined;
    private frame = 0;

    constructor(context: Pick<CliContext, "stdout" | "stderr" | "env">, options: UiOptions) {
        this.stdout = context.stdout;
        this.stderr = context.stderr;
        this.json = options.json;
        this.quiet = options.quiet;
        this.interactive = Boolean(context.stderr.isTTY) && !options.json && !options.quiet;

        const useColor = options.color ?? shouldUseColor(context);
        const wrap = (open: number, close: number): Style => (text) => (useColor ? `\u001B[${open}m${text}\u001B[${close}m` : text);
        this.green = wrap(32, 39);
        this.red = wrap(31, 39);
        this.yellow = wrap(33, 39);
        this.dim = wrap(2, 22);
        this.bold = wrap(1, 22);
    }

    /** Writes a result line to stdout (human mode only). */
    out(line = ""): void {
        if (!this.json) this.stdout.write(`${line}\n`);
    }

    /** Writes machine-readable output to stdout (JSON mode only). */
    data(value: unknown): void {
        if (this.json) this.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
    }

    /** Diagnostic message on stderr, hidden with --quiet and --json. */
    info(message: string): void {
        if (this.quiet || this.json) return;
        this.clearProgress();
        this.stderr.write(`${message}\n`);
    }

    success(message: string): void {
        this.info(`${this.green("✓")} ${message}`);
    }

    warn(message: string): void {
        this.clearProgress();
        this.stderr.write(`${this.yellow("!")} ${message}\n`);
    }

    error(message: string, hint?: string): void {
        this.clearProgress();
        this.stderr.write(`${this.red("✗")} ${message}\n`);
        if (hint) this.stderr.write(`  ${this.dim(hint)}\n`);
    }

    /** Shows the state of a running task: an updating line on terminals, one line per status change otherwise. */
    progress(result: ResultResponse): void {
        if (this.quiet || this.json) return;
        const percent = typeof result.progress === "number" ? ` ${Math.round(result.progress * 100)}%` : "";
        if (this.interactive) {
            const spinner = SPINNER[this.frame++ % SPINNER.length];
            this.stderr.write(`\r\u001B[2K${this.dim(spinner ?? "")} ${result.status}${percent}`);
            this.progressVisible = true;
        } else if (result.status !== this.lastStatus) {
            this.stderr.write(`${result.status}${percent}\n`);
        }
        this.lastStatus = result.status;
    }

    clearProgress(): void {
        if (this.progressVisible) {
            this.stderr.write("\r\u001B[2K");
            this.progressVisible = false;
        }
    }
}

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

function shouldUseColor(context: Pick<CliContext, "stderr" | "env">): boolean {
    if (context.env.NO_COLOR !== undefined && context.env.NO_COLOR !== "") return false;
    if (context.env.FORCE_COLOR !== undefined && context.env.FORCE_COLOR !== "0") return true;
    return Boolean(context.stderr.isTTY);
}
