import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { BflClient } from "@conducolabs/bfl-js";
import { vi } from "vitest";
import { run } from "../src/cli.js";
import type { CliContext } from "../src/context.js";

export type MockReply = Response | Error | ((url: string, init: RequestInit) => Response | Promise<Response>);

export interface RecordedCall {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: Record<string, unknown> | undefined;
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

export function file(data: string | Uint8Array, contentType: string): Response {
    return new Response(Buffer.from(typeof data === "string" ? new TextEncoder().encode(data) : data), { headers: { "content-type": contentType } });
}

export const submitted = (id = "task-1") => ({ id, polling_url: `https://api.us1.bfl.ai/v1/get_result?id=${id}`, cost: 1.4 });
export const ready = (id = "task-1", result: Record<string, unknown> = { sample: `https://delivery.bfl.ai/${id}/sample.jpeg` }) =>
    ({ id, status: "Ready", result, cost: 1.4 });

export interface Harness {
    context: CliContext;
    calls: RecordedCall[];
    stdout: () => string;
    stderr: () => string;
    cwd: string;
    run: (...args: string[]) => Promise<number>;
    cleanup: () => Promise<void>;
    remaining: () => number;
}

/**
 * Creates an isolated CLI environment: a temporary working directory, captured output and a real
 * SDK client whose HTTP requests are answered by the given replies in order.
 */
export async function harness(replies: MockReply[] = [], options: { env?: Record<string, string | undefined>; tty?: boolean } = {}): Promise<Harness> {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "bfl-cli-test-"));
    const queue = [...replies];
    const calls: RecordedCall[] = [];
    let out = "";
    let err = "";

    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
        const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
        calls.push({
            url,
            method: init.method ?? "GET",
            headers,
            body: typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : undefined,
        });
        const reply = queue.shift();
        if (reply === undefined) throw new Error(`Unexpected request: ${init.method ?? "GET"} ${url}`);
        if (reply instanceof Error) throw reply;
        return typeof reply === "function" ? reply(url, init) : reply;
    });

    const context: CliContext = {
        env: { BFL_API_KEY: "test-key", ...options.env },
        stdout: { write: (chunk: string) => (out += chunk), isTTY: options.tty },
        stderr: { write: (chunk: string) => (err += chunk), isTTY: options.tty },
        cwd,
        createClient: (clientOptions) => new BflClient({ ...clientOptions, fetch, retryBaseDelayMs: 0, maxRetries: 0 }),
    };

    return {
        context,
        calls,
        cwd,
        stdout: () => out,
        stderr: () => err,
        run: (...args: string[]) => run(["node", "bfl-cli", ...args], context),
        cleanup: () => rm(cwd, { recursive: true, force: true }),
        remaining: () => queue.length,
    };
}
