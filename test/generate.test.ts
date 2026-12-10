import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { file, harness, json, ready, submitted, type Harness } from "./helpers.js";

let h: Harness | undefined;
afterEach(async () => {
    await h?.cleanup();
    h = undefined;
});

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

describe("generate", () => {
    it("submits, waits and saves the image named after the task id", async () => {
        h = await harness([json(submitted()), json(ready()), file(JPEG, "image/jpeg")]);

        const code = await h.run("generate", "-m", "flux-2-pro", "-p", "A lighthouse", "--width", "1024", "--height", "768", "--seed", "7");

        expect(code).toBe(0);
        expect(h.calls[0]).toMatchObject({
            url: "https://api.bfl.ai/v1/flux-2-pro",
            method: "POST",
            body: { prompt: "A lighthouse", width: 1024, height: 768, seed: 7 },
        });
        expect(h.calls[0]?.headers["x-key"]).toBe("test-key");
        expect(h.calls[1]?.url).toBe(submitted().polling_url);
        expect(h.calls[2]?.headers["x-key"]).toBeUndefined();

        const saved = path.join(h.cwd, "task-1.jpg");
        expect(await readFile(saved)).toEqual(Buffer.from(JPEG));
        expect(h.stdout()).toBe(`${saved}\n`);
        expect(h.stderr()).toContain("Submitting to FLUX.2 [pro]");
        expect(h.stderr()).toContain("Done (1.4 credits). Saved 1 file:");
    });

    it("supports the gen alias, output directory, custom file name and JSON output", async () => {
        h = await harness([json(submitted()), json(ready()), file(JPEG, "image/png")]);
        const code = await h.run("--json", "gen", "-m", "flux-2-klein-4b", "-p", "x", "-o", "out/nested", "--filename", "../My Image?");
        expect(code).toBe(0);
        const output = JSON.parse(h.stdout()) as { id: string; files: string[]; cost: number };
        expect(output).toMatchObject({ id: "task-1", status: "Ready", cost: 1.4 });
        expect(output.files).toEqual([path.join(h.cwd, "out", "nested", "My_Image_.png")]);
        expect(h.stderr()).toBe("");
    });

    it("does not overwrite existing files unless --overwrite is given", async () => {
        h = await harness([
            json(submitted()), json(ready()), file(JPEG, "image/jpeg"),
            json(submitted()), json(ready()), file(JPEG, "image/jpeg"),
        ]);
        await writeFile(path.join(h.cwd, "task-1.jpg"), "old");
        await h.run("-q", "generate", "-m", "flux-2-pro", "-p", "x");
        expect((await readdir(h.cwd)).sort()).toEqual(["task-1-1.jpg", "task-1.jpg"]);
        expect(await readFile(path.join(h.cwd, "task-1.jpg"), "utf8")).toBe("old");

        await h.run("-q", "generate", "-m", "flux-2-pro", "-p", "x", "--overwrite");
        expect(await readFile(path.join(h.cwd, "task-1.jpg"))).toEqual(Buffer.from(JPEG));
    });

    it("saves several samples and a draft-cache bundle", async () => {
        const result = {
            samples: ["https://delivery.bfl.ai/a.jpeg", "https://delivery.bfl.ai/b.jpeg"],
            draft_cache: "https://delivery.bfl.ai/draft.bin",
        };
        h = await harness([json(submitted("v")), json(ready("v", result)), file(JPEG, "image/jpeg"), file(JPEG, "image/jpeg"), file("x", "application/octet-stream")]);
        expect(await h.run("generate", "-m", "flux-3-video", "-p", "Waves", "--param", "draft=true")).toBe(0);
        expect((await readdir(h.cwd)).sort()).toEqual(["v-1.jpg", "v-2.jpg", "v.draft.bin"]);
        expect(h.calls[0]?.body).toEqual({ prompt: "Waves", draft: true, mode: "t2v" });
    });

    it("prints the result URLs with --no-download", async () => {
        h = await harness([json(submitted()), json(ready())]);
        expect(await h.run("generate", "-m", "flux-2-pro", "-p", "x", "--no-download")).toBe(0);
        expect(h.stdout()).toBe("https://delivery.bfl.ai/task-1/sample.jpeg\n");
        expect(h.calls).toHaveLength(2);
    });

    it("prints only the task id with --no-wait", async () => {
        h = await harness([json(submitted("abc"))]);
        expect(await h.run("generate", "-m", "flux-2-pro", "-p", "x", "--no-wait")).toBe(0);
        expect(h.stdout()).toBe("abc\n");
        expect(h.stderr()).toContain("bfl-cli status abc --wait");
    });

    it("prints the submit response as JSON with --no-wait --json", async () => {
        h = await harness([json(submitted("abc"))]);
        expect(await h.run("--json", "generate", "-m", "flux-2-pro", "-p", "x", "--no-wait")).toBe(0);
        expect(JSON.parse(h.stdout())).toEqual(submitted("abc"));
    });

    it("hands the result to a webhook", async () => {
        h = await harness([json({ id: "w", status: "processing", webhook_url: "https://example.com/hook" })]);
        const code = await h.run("generate", "-m", "flux-2-pro", "-p", "x", "--webhook-url", "https://example.com/hook", "--webhook-secret", "s");
        expect(code).toBe(0);
        expect(h.calls[0]?.body).toMatchObject({ webhook_url: "https://example.com/hook", webhook_secret: "s" });
        expect(h.stderr()).toContain("The result will be sent to https://example.com/hook");
        expect(h.stdout()).toBe("w\n");
    });

    it("rejects webhooks for models without webhook support", async () => {
        h = await harness();
        expect(await h.run("generate", "-m", "flux-3-image", "-p", "x", "--webhook-url", "https://example.com")).toBe(2);
        expect(h.stderr()).toContain("flux-3-image does not support webhooks.");
    });

    it("shows the progress of a running task", async () => {
        h = await harness([json(submitted()), json({ id: "task-1", status: "Generating", progress: 0.42 }), json(ready()), file(JPEG, "image/jpeg")]);
        expect(await h.run("generate", "-m", "flux-2-pro", "-p", "x")).toBe(0);
        expect(h.stderr()).toContain("Generating 42%\nReady\n");
    });
});

describe("generate input mapping", () => {
    it("maps input files to numbered fields and passes URLs through", async () => {
        h = await harness([json(submitted()), json(ready()), file(JPEG, "image/jpeg")]);
        await writeFile(path.join(h.cwd, "a.png"), "AAA");
        await h.run("generate", "-m", "flux-2-pro", "-p", "Combine", "-i", "a.png", "-i", "https://example.com/b.jpg");
        expect(h.calls[0]?.body).toEqual({
            prompt: "Combine",
            input_image: Buffer.from("AAA").toString("base64"),
            input_image_2: "https://example.com/b.jpg",
        });
    });

    it("maps input files to list fields", async () => {
        h = await harness([json(submitted()), json(ready()), file(JPEG, "image/jpeg")]);
        await h.run("generate", "-m", "flux-3.1-image", "-p", "x", "-i", "https://e.com/1.png", "-i", "data:image/png;base64,AA==");
        expect(h.calls[0]?.body).toMatchObject({ images: ["https://e.com/1.png", "data:image/png;base64,AA=="] });
    });

    it("maps input files to named fields in order", async () => {
        h = await harness([json(submitted()), json(ready()), file(JPEG, "image/jpeg")]);
        await h.run("generate", "-m", "flux-pro-1.0-fill", "-p", "A door", "-i", "https://e.com/house.png", "-i", "https://e.com/mask.png");
        expect(h.calls[0]?.body).toEqual({ prompt: "A door", image: "https://e.com/house.png", mask: "https://e.com/mask.png" });
    });

    it("uses i2v with keyframes for flux-3-video when inputs are given", async () => {
        h = await harness([json(submitted())]);
        await h.run("generate", "-m", "flux-3-video", "-p", "x", "-i", "https://e.com/start.png", "--no-wait");
        expect(h.calls[0]?.body).toEqual({ prompt: "x", keyframes: ["https://e.com/start.png"], mode: "i2v" });
    });

    it("allows draft_enhance without a prompt", async () => {
        h = await harness([json(submitted())]);
        await writeFile(path.join(h.cwd, "draft.bin"), "D");
        expect(await h.run("generate", "-m", "flux-3-video", "--param", "mode=draft_enhance", "--param", "draft_cache=@draft.bin", "--no-wait")).toBe(0);
        expect(h.calls[0]?.body).toEqual({ mode: "draft_enhance", draft_cache: Buffer.from("D").toString("base64") });
    });

    it("merges --config, shortcut options and --param (later wins)", async () => {
        h = await harness([json(submitted())]);
        await writeFile(path.join(h.cwd, "cfg.json"), JSON.stringify({ prompt: "from config", width: 512, safety_tolerance: 1, raw: false }));
        await h.run(
            "generate", "-m", "flux-pro-1.1-ultra", "-c", "cfg.json", "-p", "from flag",
            "--aspect-ratio", "21:9", "--output-format", "png", "--safety-tolerance", "3",
            "--param", "raw=true", "--param", "image_prompt_strength=0.3", "--param", 'prompt="quoted"', "--no-wait",
        );
        expect(h.calls[0]?.body).toEqual({
            prompt: "quoted",
            width: 512,
            safety_tolerance: 3,
            raw: true,
            aspect_ratio: "21:9",
            output_format: "png",
            image_prompt_strength: 0.3,
        });
    });

    it("runs a FLUX.2 [klein] LoRA (beta) with finetune id and strength", async () => {
        h = await harness([json(submitted())]);
        const code = await h.run("generate", "-m", "flux-2-klein-9b-kv-finetuned", "--finetune-id", "org-1/my-lora", "--finetune-strength", "0.8", "-p", "ohwx", "--no-wait");
        expect(code).toBe(0);
        expect(h.calls[0]).toMatchObject({
            url: "https://api.bfl.ai/v1/flux-2-klein-9b-kv-finetuned",
            body: { prompt: "ohwx", finetune_id: "org-1/my-lora", finetune_strength: 0.8 },
        });
        expect(h.stderr()).toContain("flux-2-klein-9b-kv-finetuned is in public beta");
    });

    it("reports unknown finetunes", async () => {
        h = await harness([json({ detail: "Finetune not found or not ready" }, 400)]);
        expect(await h.run("generate", "-m", "flux-2-klein-4b-finetuned", "--finetune-id", "nope", "-p", "x")).toBe(1);
        expect(h.stderr()).toContain("Finetune not found or not ready");
        expect(h.stderr()).toContain("matches the base model and precision of the LoRA");
    });

    it("sends the finetune id", async () => {
        h = await harness([json(submitted())]);
        await h.run("generate", "-m", "flux-pro-1.1-ultra-finetuned", "--finetune-id", "my-lora", "-p", "TOK", "--no-wait");
        expect(h.calls[0]?.body).toEqual({ prompt: "TOK", finetune_id: "my-lora" });
    });

    it.each([
        [["-m", "flux-pro", "-p", "x"], 'Unknown model "flux-pro"'],
        [["-m", "flux-2-pro"], "flux-2-pro requires a prompt (--prompt)."],
        [["-m", "flux-2-pro", "-p", "   "], "requires a prompt"],
        [["-m", "flux-pro-1.1-ultra-finetuned", "-p", "x"], "requires --finetune-id"],
        [["-m", "flux-2-klein-base-4b-finetuned", "-p", "x", "--finetune-id", " "], "flux-2-klein-base-4b-finetuned requires --finetune-id"],
        [["-m", "flux-2-klein-4b", "-p", "x", "-i", "a", "-i", "b", "-i", "c", "-i", "d", "-i", "e"], "accepts at most 4 inputs, got 5"],
        [["-m", "flux-tools/deblur-v1", "-i", "a", "-i", "b"], "accepts at most 1 input, got 2"],
        [["-m", "flux-2-pro", "-p", "x", "-i", "missing.png"], "File not found: missing.png"],
        [["-m", "flux-2-pro", "-p", "x", "-i", "."], "Not a file: ."],
        [["-m", "flux-2-pro", "-p", "x", "-i", ""], "Empty file path."],
        [["-m", "flux-2-pro", "-p", "x", "--param", "novalue"], 'Invalid --param "novalue"'],
        [["-m", "flux-2-pro", "-p", "x", "--param", "__proto__=1"], 'Invalid parameter name "__proto__"'],
        [["-m", "flux-2-pro", "-p", "x", "--param", "a-b=1"], 'Invalid parameter name "a-b"'],
        [["-m", "flux-2-pro", "-p", "x", "-c", "nope.json"], "Configuration file not found: nope.json"],
    ])("rejects %j", async (args, message) => {
        h = await harness();
        expect(await h.run("generate", ...args)).toBe(2);
        expect(h.stderr()).toContain(message);
        expect(h.calls).toHaveLength(0);
    });

    it.each([
        ["{broken", "is not valid JSON"],
        ["[1,2]", "must contain a JSON object"],
        ["null", "must contain a JSON object"],
    ])("rejects config file content %s", async (content, message) => {
        h = await harness();
        await writeFile(path.join(h.cwd, "cfg.json"), content);
        expect(await h.run("generate", "-m", "flux-2-pro", "-p", "x", "-c", "cfg.json")).toBe(2);
        expect(h.stderr()).toContain(message);
    });

    it.each([
        [["--width", "abc"], "Must be an integer."],
        [["--timeout", "0"], "Must be a positive number."],
        [["--finetune-strength", "-1"], "Must be zero or a positive number."],
        [["--finetune-strength", " "], "Must be zero or a positive number."],
    ])("validates option values %j", async (args, message) => {
        h = await harness();
        expect(await h.run("generate", "-m", "flux-2-pro", "-p", "x", ...args)).toBe(2);
        expect(h.stderr()).toContain(message);
    });

    it("requires --model", async () => {
        h = await harness();
        expect(await h.run("generate", "-p", "x")).toBe(2);
        expect(h.stderr()).toContain("required option '-m, --model <model>' not specified");
    });
});

describe("generate errors", () => {
    it("exits with 3 and shows the reasons when content is moderated", async () => {
        h = await harness([
            json(submitted()),
            json({ id: "task-1", status: "Request Moderated", result: null, details: { "Moderation Reasons": ["Violence"] } }),
        ]);
        expect(await h.run("generate", "-m", "flux-2-pro", "-p", "x")).toBe(3);
        expect(h.stderr()).toContain("blocked by content moderation (Request Moderated): Violence.");
        expect(h.stderr()).toContain("Adjust the prompt");
    });

    it("exits with 3 when the task fails", async () => {
        h = await harness([json(submitted()), json({ id: "task-1", status: "Error", details: { error: "boom" } })]);
        expect(await h.run("generate", "-m", "flux-2-pro", "-p", "x")).toBe(3);
        expect(h.stderr()).toContain('ended with status "Error": boom');
    });

    it("exits with 4 on timeout", async () => {
        h = await harness([json(submitted()), () => json({ id: "task-1", status: "Pending" })]);
        expect(await h.run("generate", "-m", "flux-2-pro", "-p", "x", "--timeout", "0.05")).toBe(4);
        expect(h.stderr()).toContain("did not finish within 50 ms");
        expect(h.stderr()).toContain("bfl-cli status <id>");
    });

    it.each([
        [402, "Add credits"],
        [401, "Check your API key"],
        [429, "Too many concurrent tasks"],
        [422, "body.width: too small"],
        [500, "status 500"],
    ])("exits with 1 for HTTP %i", async (status, message) => {
        const body = status === 422 ? { detail: [{ loc: ["body", "width"], msg: "too small", type: "x" }] } : { detail: "failed" };
        h = await harness([json(body, status)]);
        expect(await h.run("generate", "-m", "flux-2-pro", "-p", "x")).toBe(1);
        expect(h.stderr()).toContain(message);
    });

    it("explains network errors", async () => {
        h = await harness([new TypeError("fetch failed")]);
        expect(await h.run("generate", "-m", "flux-2-pro", "-p", "x")).toBe(1);
        expect(h.stderr()).toContain("NODE_USE_ENV_PROXY=1");
    });
});
