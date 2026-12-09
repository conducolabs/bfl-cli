import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BflClient, ResultResponse } from "@conducolabs/bfl-js";

/** Collects all downloadable URLs of a result: `sample`, `samples` (array or map) and a draft-cache bundle. */
export function collectOutputs(result: ResultResponse): Array<{ url: string; kind: "sample" | "draft_cache" }> {
    const outputs: Array<{ url: string; kind: "sample" | "draft_cache" }> = [];
    const seen = new Set<string>();
    const add = (value: unknown, kind: "sample" | "draft_cache") => {
        if (typeof value === "string" && /^https?:\/\//i.test(value) && !seen.has(value)) {
            seen.add(value);
            outputs.push({ url: value, kind });
        }
    };
    const data = result.result;
    if (!data) return outputs;
    add(data.sample, "sample");
    if (Array.isArray(data.samples)) data.samples.forEach((value) => add(value, "sample"));
    else if (typeof data.samples === "object" && data.samples !== null) Object.values(data.samples).forEach((value) => add(value, "sample"));
    add(data.draft_cache, "draft_cache");
    return outputs;
}

/** Makes a string safe to use as a file name. */
export function sanitizeFilename(name: string): string {
    const cleaned = name.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+/, "").slice(0, 120);
    return cleaned === "" ? "result" : cleaned;
}

/** Writes data to `<dir>/<base>.<ext>` without overwriting existing files (unless `overwrite`). */
export async function writeUnique(dir: string, base: string, extension: string, data: Uint8Array, overwrite: boolean): Promise<string> {
    await mkdir(dir, { recursive: true });
    for (let attempt = 0; ; attempt++) {
        const file = path.join(dir, `${base}${attempt === 0 ? "" : `-${attempt}`}.${extension}`);
        try {
            await writeFile(file, data, { flag: overwrite ? "w" : "wx" });
            return file;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "EEXIST" && attempt < 1000) continue;
            throw error;
        }
    }
}

export interface SaveOptions {
    dir: string;
    basename: string;
    overwrite: boolean;
}

/** Downloads every output of a ready result and returns the written file paths. */
export async function saveOutputs(client: BflClient, result: ResultResponse, options: SaveOptions): Promise<string[]> {
    const outputs = collectOutputs(result);
    const samples = outputs.filter((output) => output.kind === "sample");
    const files: string[] = [];
    let sampleIndex = 0;

    for (const output of outputs) {
        const file = await client.download(output.url);
        let base = sanitizeFilename(options.basename);
        if (output.kind === "draft_cache") base = `${base}.draft`;
        else if (samples.length > 1) base = `${base}-${++sampleIndex}`;
        const extension = output.kind === "draft_cache" ? "bin" : file.extension;
        files.push(await writeUnique(options.dir, base, extension, file.data, options.overwrite));
    }
    return files;
}
