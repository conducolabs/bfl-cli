import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { MODELS, type ModelId } from "@conducolabs/bfl-js";
import { UsageError } from "./errors.js";

/** Largest local file the CLI will upload (the API accepts up to 50 MB for videos, 20 MB for images). */
export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Turns a CLI media argument into something the API accepts:
 * http(s) URLs and data URIs are passed through, everything else is read as a local file and base64-encoded.
 */
export async function loadMedia(value: string, cwd: string): Promise<string> {
    if (/^https?:\/\//i.test(value) || /^data:/i.test(value)) return value;
    if (value.trim() === "") throw new UsageError("Empty file path.");

    const file = path.resolve(cwd, value);
    let info;
    try {
        info = await stat(file);
    } catch {
        throw new UsageError(`File not found: ${value}`);
    }
    if (!info.isFile()) throw new UsageError(`Not a file: ${value}`);
    if (info.size > MAX_MEDIA_BYTES) {
        throw new UsageError(`File too large (${Math.round(info.size / 1024 / 1024)} MB, max. 50 MB): ${value}. Upload it somewhere and pass the URL instead.`);
    }
    return (await readFile(file)).toString("base64");
}

/**
 * Parses `key=value`. Values are interpreted as JSON when possible (numbers, booleans, null, arrays, objects,
 * quoted strings), otherwise taken literally. `key=@path` loads a local file as base64.
 */
export async function parseParam(raw: string, cwd: string): Promise<[string, unknown]> {
    const separator = raw.indexOf("=");
    if (separator <= 0) throw new UsageError(`Invalid --param "${raw}". Use key=value.`);
    const key = raw.slice(0, separator).trim();
    const value = raw.slice(separator + 1);
    if (!KEY_PATTERN.test(key) || FORBIDDEN_KEYS.has(key)) throw new UsageError(`Invalid parameter name "${key}".`);
    if (value.startsWith("@")) return [key, await loadMedia(value.slice(1), cwd)];
    return [key, parseValue(value)];
}

export function parseValue(value: string): unknown {
    const trimmed = value.trim();
    if (trimmed === "") return "";
    if (/^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)$/.test(trimmed) || /^[[{"]/.test(trimmed)) {
        try {
            return JSON.parse(trimmed) as unknown;
        } catch {
            return value;
        }
    }
    return value;
}

/** Reads a JSON object from a file (`--config`). */
export async function loadConfig(file: string, cwd: string): Promise<Record<string, unknown>> {
    let text: string;
    try {
        text = await readFile(path.resolve(cwd, file), "utf8");
    } catch {
        throw new UsageError(`Configuration file not found: ${file}`);
    }
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch (error) {
        throw new UsageError(`Configuration file is not valid JSON: ${file} (${(error as Error).message})`);
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new UsageError(`Configuration file must contain a JSON object: ${file}`);
    }
    return value as Record<string, unknown>;
}

/** Maps a list of input files/URLs onto the media fields of a model. */
export async function mapInputs(model: ModelId, inputs: string[], cwd: string): Promise<Record<string, unknown>> {
    if (inputs.length === 0) return {};
    const spec = MODELS[model].mediaInput;
    if (!spec) throw new UsageError(`${model} does not accept input files.`);

    const max = spec.style === "fields" ? spec.fields.length : spec.max;
    if (inputs.length > max) {
        throw new UsageError(`${model} accepts at most ${max} input${max === 1 ? "" : "s"}, got ${inputs.length}.`);
    }
    const media = await Promise.all(inputs.map((input) => loadMedia(input, cwd)));

    switch (spec.style) {
        case "numbered":
            return Object.fromEntries(media.map((value, index) => [index === 0 ? spec.field : `${spec.field}_${index + 1}`, value]));
        case "list":
            return { [spec.field]: media };
        case "fields":
            return Object.fromEntries(media.map((value, index) => [spec.fields[index], value]));
    }
}

/** Describes which fields `--input` fills for a model, for help texts. */
export function describeInputs(model: ModelId): string {
    const spec = MODELS[model].mediaInput;
    if (!spec) return "none";
    switch (spec.style) {
        case "numbered":
            return spec.max === 1 ? spec.field : `${spec.field}, ${spec.field}_2 … ${spec.field}_${spec.max}`;
        case "list":
            return `${spec.field}[] (up to ${spec.max})`;
        case "fields":
            return spec.fields.join(", ");
    }
}
