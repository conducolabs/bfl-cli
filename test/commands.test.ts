import { readFile } from "node:fs/promises";
import path from "node:path";
import { MODEL_IDS } from "@conducolabs/bfl-js";
import { afterEach, describe, expect, it } from "vitest";
import { VERSION } from "../src/version.js";
import { file, harness, json, ready, type Harness } from "./helpers.js";

let h: Harness | undefined;
afterEach(async () => {
    await h?.cleanup();
    h = undefined;
});

describe("program", () => {
    it("prints help", async () => {
        h = await harness();
        expect(await h.run("--help")).toBe(0);
        expect(h.stdout()).toContain("Usage: bfl-cli");
        expect(h.stdout()).toContain("BFL_API_KEY");
    });

    it("prints help of a command", async () => {
        h = await harness();
        expect(await h.run("generate", "--help")).toBe(0);
        expect(h.stdout()).toContain("bfl-cli generate -m flux-2-pro");
    });

    it("prints the version", async () => {
        h = await harness();
        expect(await h.run("--version")).toBe(0);
        expect(h.stdout()).toBe(`${VERSION}\n`);
    });

    it("rejects unknown commands", async () => {
        h = await harness();
        expect(await h.run("draw")).toBe(2);
        expect(h.stderr()).toContain("unknown command 'draw'");
    });

    it("requires an API key", async () => {
        h = await harness([], { env: { BFL_API_KEY: undefined } });
        expect(await h.run("credits")).toBe(2);
        expect(h.stderr()).toContain("No API key found. Set the BFL_API_KEY environment variable");
    });

    it("warns when the API key is passed on the command line", async () => {
        h = await harness([json({ credits: 1 })], { env: { BFL_API_KEY: undefined } });
        expect(await h.run("--api-key", "cli-key", "credits")).toBe(0);
        expect(h.calls[0]?.headers["x-key"]).toBe("cli-key");
        expect(h.stderr()).toContain("Prefer BFL_API_KEY");
    });

    it("uses --region, BFL_REGION and BFL_BASE_URL", async () => {
        h = await harness([json({ credits: 1 }), json({ credits: 1 }), json({ credits: 1 })], { env: { BFL_REGION: "us" } });
        await h.run("credits");
        await h.run("--region", "eu", "credits");
        h.context.env.BFL_BASE_URL = "https://proxy.example.com";
        await h.run("credits");
        expect(h.calls.map((call) => call.url)).toEqual([
            "https://api.us.bfl.ai/v1/credits",
            "https://api.eu.bfl.ai/v1/credits",
            "https://proxy.example.com/v1/credits",
        ]);
    });

    it("rejects unknown regions", async () => {
        h = await harness([], { env: { BFL_REGION: "us1" } });
        expect(await h.run("credits")).toBe(2);
        expect(h.stderr()).toContain('Unknown region "us1"');
        expect(await h.run("--region", "mars", "credits")).toBe(2);
        expect(h.stderr()).toContain("Allowed choices are global, eu, us");
    });

    it("uses colors on terminals unless disabled", async () => {
        h = await harness([], { env: { BFL_API_KEY: undefined }, tty: true });
        await h.run("credits");
        expect(h.stderr()).toContain("\u001B[31m✗\u001B[39m");

        h.context.env.NO_COLOR = "1";
        await h.run("credits");
        expect(h.stderr()).toContain("\n✗ No API key");
    });

    it("honours --no-color and FORCE_COLOR", async () => {
        h = await harness([], { env: { BFL_API_KEY: undefined, FORCE_COLOR: "1" } });
        await h.run("credits");
        expect(h.stderr()).toContain("\u001B[31m");
        const before = h.stderr().length;
        await h.run("--no-color", "credits");
        expect(h.stderr().slice(before)).not.toContain("\u001B[");
    });
});

describe("status", () => {
    it("shows a pending task", async () => {
        h = await harness([json({ id: "t", status: "Pending", progress: 0.5 })]);
        expect(await h.run("status", "t")).toBe(0);
        expect(h.calls[0]?.url).toBe("https://api.bfl.ai/v1/get_result?id=t");
        expect(h.stdout()).toContain("Task:   t\nStatus: Pending (50%)");
    });

    it("follows a polling URL", async () => {
        h = await harness([json(ready("t"))]);
        await h.run("status", "t", "--polling-url", "https://api.eu2.bfl.ai/v1/get_result?id=t");
        expect(h.calls[0]?.url).toBe("https://api.eu2.bfl.ai/v1/get_result?id=t");
        expect(h.stdout()).toContain("URL:    https://delivery.bfl.ai/t/sample.jpeg");
        expect(h.stdout()).toContain("Cost:   1.4 credits");
    });

    it("refuses untrusted polling URLs", async () => {
        h = await harness();
        expect(await h.run("status", "t", "--polling-url", "https://evil.example.com/x")).toBe(1);
        expect(h.stderr()).toContain("untrusted polling URL host");
    });

    it("shows moderation reasons, errors and draft bundles", async () => {
        h = await harness([
            json({ id: "m", status: "Content Moderated", details: { "Moderation Reasons": ["Violence", "Self Harm"] } }),
            json({ id: "e", status: "Error", details: { error: "boom" } }),
            json(ready("d", { sample: "https://delivery.bfl.ai/d.mp4", draft_cache: "https://delivery.bfl.ai/d.bin" })),
        ]);
        await h.run("status", "m");
        await h.run("status", "e");
        await h.run("status", "d");
        expect(h.stdout()).toContain("Status: Content Moderated\nReasons: Violence, Self Harm");
        expect(h.stdout()).toContain("Error:  boom");
        expect(h.stdout()).toContain("Draft:    https://delivery.bfl.ai/d.bin");
    });

    it("waits and downloads the result", async () => {
        h = await harness([json(ready("t")), file("IMG", "image/webp")]);
        expect(await h.run("status", "t", "--wait", "--download", "-o", "dl", "--filename", "final")).toBe(0);
        const saved = path.join(h.cwd, "dl", "final.webp");
        expect(await readFile(saved, "utf8")).toBe("IMG");
        expect(h.stdout()).toContain(`saved: ${saved}`);
    });

    it("prints JSON including downloaded files", async () => {
        h = await harness([json(ready("t")), file("IMG", "image/jpeg")]);
        await h.run("--json", "status", "t", "-d", "--overwrite");
        expect(JSON.parse(h.stdout())).toMatchObject({ id: "t", status: "Ready", files: [path.join(h.cwd, "t.jpg")] });
    });

    it("does not download unfinished tasks", async () => {
        h = await harness([json({ id: "t", status: "Pending" })]);
        await h.run("status", "t", "--download");
        expect(h.calls).toHaveLength(1);
    });

    it("exits with 3 when waiting on a failed task", async () => {
        h = await harness([json({ id: "t", status: "Error" })]);
        expect(await h.run("status", "t", "--wait")).toBe(3);
    });
});

describe("models", () => {
    it("lists all models grouped by family", async () => {
        h = await harness();
        expect(await h.run("models")).toBe(0);
        for (const id of MODEL_IDS) expect(h.stdout()).toContain(id);
        expect(h.stdout()).toContain("FLUX.2\n");
        expect(h.stdout()).toContain("--input → input_image, input_image_2 … input_image_8");
        expect(h.stdout()).toContain("--input → images[] (up to 10)");
        expect(h.stdout()).toContain("--input → image, mask");
        expect(h.stdout()).toMatch(/flux-2-klein-9b-kv-finetuned .*\[beta, needs --finetune-id\]/);
        expect(h.stdout()).toMatch(/flux-pro-1\.1-ultra-finetuned .*\[needs --finetune-id\]/);
    });

    it("filters video and image models", async () => {
        h = await harness();
        await h.run("--json", "models", "--video");
        const video = JSON.parse(h.stdout()) as Array<{ id: string; output: string; inputs: string }>;
        expect(video.map((model) => model.id)).toEqual(["flux-3-video", "flux-3.1-video", "flux-tools/video-edit-v1", "flux-tools/video-upscale-v1"]);
        expect(video[0]?.inputs).toBe("keyframes[] (up to 10)");

        h = await harness();
        await h.run("--json", "models", "--image");
        const image = JSON.parse(h.stdout()) as Array<{ output: string }>;
        expect(image.every((model) => model.output === "image")).toBe(true);
        expect(image).toHaveLength(MODEL_IDS.length - 4);
    });
});

describe("credits", () => {
    it("shows the balance", async () => {
        h = await harness([json({ credits: 1977.370312 })]);
        expect(await h.run("credits")).toBe(0);
        expect(h.stdout()).toBe("1977.37 credits\n");
    });

    it("prints JSON", async () => {
        h = await harness([json({ credits: 12.5 })]);
        await h.run("--json", "credits");
        expect(JSON.parse(h.stdout())).toEqual({ credits: 12.5 });
    });
});

describe("finetunes", () => {
    it("lists finetunes", async () => {
        h = await harness([json({ finetunes: ["a", { id: "b" }] })]);
        expect(await h.run("finetunes", "list")).toBe(0);
        expect(h.stdout()).toBe('a\n{"id":"b"}\n');
    });

    it("reports an empty list", async () => {
        h = await harness([json({ finetunes: [] })]);
        await h.run("finetunes", "list");
        expect(h.stderr()).toContain("No finetunes found.");
    });

    it("shows details", async () => {
        h = await harness([json({ finetune_details: { trigger_word: "TOK", iterations: 300 } })]);
        expect(await h.run("finetunes", "show", "a/b")).toBe(0);
        expect(h.calls[0]?.url).toBe("https://api.bfl.ai/v1/finetune_details?finetune_id=a%2Fb");
        expect(h.stdout()).toBe("trigger_word: TOK\niterations: 300\n");
    });

    it("prints details as JSON", async () => {
        h = await harness([json({ finetune_details: {} })]);
        await h.run("--json", "finetunes", "show", "x");
        expect(JSON.parse(h.stdout())).toEqual({ finetune_details: {} });
    });

    it("requires --yes to delete", async () => {
        h = await harness();
        expect(await h.run("finetunes", "delete", "x")).toBe(2);
        expect(h.stderr()).toContain("cannot be undone");
        expect(h.calls).toHaveLength(0);
    });

    it("deletes a finetune", async () => {
        h = await harness([json({ status: "ok", message: "m", deleted_finetune_id: "x", timestamp: "t" })]);
        expect(await h.run("finetunes", "delete", "x", "--yes")).toBe(0);
        expect(h.calls[0]).toMatchObject({ method: "POST", body: { finetune_id: "x" } });
        expect(h.stderr()).toContain("Deleted finetune x.");
    });
});
