import { REGION_BASE_URLS, type BflClient, type BflRegion } from "@conducolabs/bfl-js";
import type { CliContext } from "../context.js";
import { UsageError } from "./errors.js";
import type { Ui } from "./ui.js";

export interface GlobalOptions {
    apiKey?: string;
    region?: string;
    baseUrl?: string;
    json?: boolean;
    quiet?: boolean;
    color?: boolean;
}

/** Creates the API client from global options and environment variables. */
export function createClientFromOptions(context: CliContext, options: GlobalOptions, ui: Ui): BflClient {
    const apiKey = options.apiKey ?? context.env.BFL_API_KEY;
    if (!apiKey || apiKey.trim() === "") {
        throw new UsageError("No API key found. Set the BFL_API_KEY environment variable (or pass --api-key).");
    }
    if (options.apiKey) {
        ui.warn("Passing the API key with --api-key exposes it in your shell history and process list. Prefer BFL_API_KEY.");
    }

    const region = options.region ?? context.env.BFL_REGION;
    if (region !== undefined && region !== "" && !Object.prototype.hasOwnProperty.call(REGION_BASE_URLS, region)) {
        throw new UsageError(`Unknown region "${region}". Use one of: ${Object.keys(REGION_BASE_URLS).join(", ")}.`);
    }

    return context.createClient({
        apiKey,
        region: region ? (region as BflRegion) : undefined,
        baseUrl: options.baseUrl ?? (context.env.BFL_BASE_URL || undefined),
    });
}
