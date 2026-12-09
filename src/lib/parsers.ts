import { InvalidArgumentError } from "commander";

export function parseInteger(value: string): number {
    if (!/^-?\d+$/.test(value.trim())) throw new InvalidArgumentError("Must be an integer.");
    return Number.parseInt(value, 10);
}

export function parsePositiveNumber(value: string): number {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) throw new InvalidArgumentError("Must be a positive number.");
    return number;
}

export function parseNonNegativeNumber(value: string): number {
    const number = Number(value);
    if (value.trim() === "" || !Number.isFinite(number) || number < 0) throw new InvalidArgumentError("Must be zero or a positive number.");
    return number;
}

export function collect(value: string, previous: string[] = []): string[] {
    return [...previous, value];
}
