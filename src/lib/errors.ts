import {
    BflApiError,
    BflAuthenticationError,
    BflConnectionError,
    BflError,
    BflInsufficientCreditsError,
    BflModerationError,
    BflRateLimitError,
    BflTaskError,
    BflTimeoutError,
    BflValidationError,
} from "@conducolabs/bfl-js";

/** Process exit codes of the CLI. */
export const ExitCode = {
    Success: 0,
    /** API, network or file system error. */
    Error: 1,
    /** Invalid command line usage. */
    Usage: 2,
    /** The task failed or was blocked by content moderation. */
    TaskFailed: 3,
    /** Waiting for the task timed out. */
    Timeout: 4,
} as const;

export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];

/** Invalid command line usage (bad option values, missing arguments, ...). */
export class UsageError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "UsageError";
    }
}

export interface FormattedError {
    message: string;
    hint?: string;
    exitCode: ExitCode;
}

/** Turns any error into a user-facing message, an optional hint and an exit code. */
export function formatError(error: unknown): FormattedError {
    if (error instanceof UsageError) {
        return { message: error.message, exitCode: ExitCode.Usage };
    }
    if (error instanceof BflModerationError) {
        return { message: error.message, hint: "Adjust the prompt or input images and try again.", exitCode: ExitCode.TaskFailed };
    }
    if (error instanceof BflTaskError) {
        return { message: error.message, exitCode: ExitCode.TaskFailed };
    }
    if (error instanceof BflTimeoutError) {
        return {
            message: error.message,
            hint: "Increase --timeout or check the task later with `bfl-cli status <id>`.",
            exitCode: ExitCode.Timeout,
        };
    }
    if (error instanceof BflAuthenticationError) {
        return { message: error.message, hint: "Check your API key (BFL_API_KEY) at https://dashboard.bfl.ai.", exitCode: ExitCode.Error };
    }
    if (error instanceof BflInsufficientCreditsError) {
        return { message: error.message, hint: "Add credits at https://dashboard.bfl.ai.", exitCode: ExitCode.Error };
    }
    if (error instanceof BflRateLimitError) {
        return { message: error.message, hint: "Too many concurrent tasks. Wait for running tasks to finish.", exitCode: ExitCode.Error };
    }
    if (error instanceof BflValidationError && /finetune not found/i.test(error.message)) {
        return {
            message: error.message,
            hint: "Check the id with `bfl-cli finetunes list` and use the -finetuned model that matches the base model and precision of the LoRA.",
            exitCode: ExitCode.Error,
        };
    }
    if (error instanceof BflValidationError) {
        return { message: error.message, hint: "See `bfl-cli models` and the API reference for valid parameters.", exitCode: ExitCode.Error };
    }
    if (error instanceof BflConnectionError) {
        return {
            message: error.message,
            hint: "Check your network connection. Behind a proxy, run Node.js with NODE_USE_ENV_PROXY=1.",
            exitCode: ExitCode.Error,
        };
    }
    if (error instanceof BflApiError || error instanceof BflError) {
        return { message: error.message, exitCode: ExitCode.Error };
    }
    if (error instanceof Error) {
        return { message: error.message, exitCode: ExitCode.Error };
    }
    return { message: String(error), exitCode: ExitCode.Error };
}
