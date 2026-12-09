import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import {
    BflApiError,
    BflError,
    BflModerationError,
    BflTaskError,
    BflTimeoutError,
} from "@conducolabs/bfl-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ExitCode, formatError, UsageError } from "../src/lib/errors.js";
import { describeInputs, loadMedia, MAX_MEDIA_BYTES, parseParam, parseValue } from "../src/lib/input.js";
import { collectOutputs, sanitizeFilename, writeUnique } from "../src/lib/output.js";
import { Ui } from "../src/lib/ui.js";
import { VERSION } from "../src/version.js";

let dir: string;
beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "bfl-cli-lib-"));
});
afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
});

describe("version", () => {
    it("matches package.json", () => {
        const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
        expect(VERSION).toBe(pkg.version);
    });
});

describe("parseValue", () => {
    it.each([
        ["42", 42],
        ["-1.5", -1.5],
        ["1e3", 1000],
        ["true", true],
        ["false", false],
        ["null", null],
        ['["a",1]', ["a", 1]],
        ['{"x":1}', { x: 1 }],
        ['"16:9"', "16:9"],
        ["16:9", "16:9"],
        ["0123", "0123"],
        ["hello world", "hello world"],
        ["[not json", "[not json"],
        ["", ""],
    ])("%j -> %j", (input, expected) => {
        expect(parseValue(input)).toEqual(expected);
    });
});

describe("parseParam and loadMedia", () => {
    it("keeps everything after the first = sign", async () => {
        await expect(parseParam("prompt=a=b", dir)).resolves.toEqual(["prompt", "a=b"]);
    });

    it("loads @files as base64", async () => {
        await writeFile(path.join(dir, "img.bin"), Buffer.from([1, 2, 3]));
        await expect(parseParam("mask=@img.bin", dir)).resolves.toEqual(["mask", "AQID"]);
    });

    it("rejects files above the size limit", async () => {
        const big = path.join(dir, "big.bin");
        const handle = await open(big, "w");
        await handle.truncate(MAX_MEDIA_BYTES + 1);
        await handle.close();
        await expect(loadMedia("big.bin", dir)).rejects.toThrow(/File too large \(50 MB, max. 50 MB\)/);
    });

    it("passes URLs and data URIs through", async () => {
        await expect(loadMedia("HTTPS://e.com/a.png", dir)).resolves.toBe("HTTPS://e.com/a.png");
        await expect(loadMedia("data:image/png;base64,AA", dir)).resolves.toBe("data:image/png;base64,AA");
    });

    it("describes media inputs", () => {
        expect(describeInputs("flux-tools/vto-v2")).toBe("person, garment");
        expect(describeInputs("flux-kontext-pro")).toBe("input_image, input_image_2 … input_image_4");
    });
});

describe("output helpers", () => {
    it("collects sample, samples (array/map) and draft cache without duplicates", () => {
        expect(collectOutputs({ id: "x", status: "Pending" })).toEqual([]);
        expect(collectOutputs({
            id: "x",
            status: "Ready",
            result: {
                sample: "https://d/a",
                samples: { one: "https://d/a", two: "https://d/b", bad: 3, local: "/etc/passwd" },
                draft_cache: "https://d/c",
            },
        })).toEqual([
            { url: "https://d/a", kind: "sample" },
            { url: "https://d/b", kind: "sample" },
            { url: "https://d/c", kind: "draft_cache" },
        ]);
    });

    it.each([
        ["task-1", "task-1"],
        ["../../etc/passwd", "etc_passwd"],
        ["a b/c\\d", "a_b_c_d"],
        ["...", "result"],
        ["", "result"],
        ["x".repeat(200), "x".repeat(120)],
    ])("sanitizeFilename(%j) = %j", (input, expected) => {
        expect(sanitizeFilename(input)).toBe(expected);
    });

    it("writes unique files and rethrows other errors", async () => {
        const first = await writeUnique(dir, "out", "txt", Buffer.from("1"), false);
        const second = await writeUnique(dir, "out", "txt", Buffer.from("2"), false);
        expect(path.basename(first)).toBe("out.txt");
        expect(path.basename(second)).toBe("out-1.txt");
        expect(await readFile(first, "utf8")).toBe("1");
        await writeFile(path.join(dir, "blocker"), "file");
        await expect(writeUnique(path.join(dir, "blocker"), "x", "txt", Buffer.from(""), false)).rejects.toThrow();
    });
});

describe("formatError", () => {
    const request = { method: "GET", url: "u" };
    it.each([
        [new UsageError("bad"), ExitCode.Usage],
        [new BflModerationError("m", { id: "x", status: "Content Moderated" }), ExitCode.TaskFailed],
        [new BflTaskError("t", { id: "x", status: "Error" }), ExitCode.TaskFailed],
        [new BflTimeoutError("slow"), ExitCode.Timeout],
        [new BflApiError("api", 418, null, request), ExitCode.Error],
        [new BflError("sdk"), ExitCode.Error],
        [new Error("plain"), ExitCode.Error],
        ["string", ExitCode.Error],
    ])("maps %s to exit code %i", (error, exitCode) => {
        expect(formatError(error).exitCode).toBe(exitCode);
        expect(formatError(error).message).toBe(error instanceof Error ? error.message : String(error));
    });
});

describe("Ui", () => {
    const create = (options: { tty?: boolean; json?: boolean; quiet?: boolean } = {}) => {
        let out = "";
        let err = "";
        const ui = new Ui(
            { stdout: { write: (c: string) => (out += c) }, stderr: { write: (c: string) => (err += c), isTTY: options.tty }, env: {} },
            { json: Boolean(options.json), quiet: Boolean(options.quiet) },
        );
        return { ui, out: () => out, err: () => err };
    };

    it("animates progress on terminals and clears the line afterwards", () => {
        const { ui, err } = create({ tty: true });
        ui.progress({ id: "x", status: "Pending" });
        ui.progress({ id: "x", status: "Generating", progress: 0.25 });
        ui.success("done");
        expect(err()).toContain("Pending");
        expect(err()).toContain("Generating 25%");
        expect(err()).toMatch(/\r\u001B\[2K\u001B\[32m✓\u001B\[39m done\n$/);
    });

    it("prints status changes line by line without a terminal", () => {
        const { ui, err } = create();
        ui.progress({ id: "x", status: "Pending" });
        ui.progress({ id: "x", status: "Pending" });
        ui.progress({ id: "x", status: "Ready" });
        expect(err()).toBe("Pending\nReady\n");
    });

    it("stays silent with --quiet and --json, except for warnings and errors", () => {
        for (const options of [{ quiet: true }, { json: true }]) {
            const { ui, err, out } = create(options);
            ui.progress({ id: "x", status: "Pending" });
            ui.info("info");
            ui.warn("careful");
            ui.error("broken", "hint");
            ui.out("human");
            expect(err()).toBe("! careful\n✗ broken\n  hint\n");
            expect(out()).toBe(options.json ? "" : "human\n");
        }
    });

    it("prints data only in JSON mode", () => {
        const human = create();
        human.ui.data({ a: 1 });
        expect(human.out()).toBe("");
        const machine = create({ json: true });
        machine.ui.data({ a: 1 });
        expect(JSON.parse(machine.out())).toEqual({ a: 1 });
    });
});

describe("entry point", () => {
    it("sets the exit code from run()", async () => {
        vi.resetModules();
        const run = vi.fn(async () => 3);
        vi.doMock("../src/cli.js", () => ({ run }));
        const previous = process.exitCode;
        try {
            await import("../src/index.js");
            expect(run).toHaveBeenCalledWith(process.argv);
            expect(process.exitCode).toBe(3);
        } finally {
            process.exitCode = previous;
            vi.doUnmock("../src/cli.js");
        }
    });
});

describe("defaultContext", () => {
    it("uses the process environment and creates real clients", async () => {
        const { defaultContext } = await import("../src/context.js");
        const { BflClient } = await import("@conducolabs/bfl-js");
        const context = defaultContext();
        expect(context.env).toBe(process.env);
        expect(context.stdout).toBe(process.stdout);
        expect(context.cwd).toBe(process.cwd());
        expect(context.createClient({ apiKey: "k" })).toBeInstanceOf(BflClient);
    });
});
