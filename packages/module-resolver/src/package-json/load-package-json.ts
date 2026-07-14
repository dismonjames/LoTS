import { readFileSync } from "node:fs";
import type { PackageJson, PackageTarget } from "./types.js";

const cache = new Map<string, PackageJson | undefined>();

export function loadPackageJson(path: string): PackageJson | undefined {
  if (cache.has(path)) return cache.get(path);
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    cache.set(path, undefined);
    return undefined;
  }
  const raw = JSON.parse(text) as unknown;
  if (!isRecord(raw)) throw new Error(`invalid package.json object: ${path}`);
  const value: PackageJson = { path };
  copyString(raw, value, "name");
  copyString(raw, value, "version");
  copyString(raw, value, "main");
  copyString(raw, value, "module");
  copyString(raw, value, "types");
  copyString(raw, value, "typings");
  if (raw.type === "module" || raw.type === "commonjs") value.type = raw.type;
  if (isTarget(raw.exports)) value.exports = raw.exports;
  if (isRecord(raw.imports) && isTarget(raw.imports))
    value.imports = raw.imports;
  if (typeof raw.sideEffects === "boolean" || isStringArray(raw.sideEffects))
    value.sideEffects = raw.sideEffects;
  cache.set(path, value);
  return value;
}

export function clearPackageJsonCache(): void {
  cache.clear();
}

function copyString(
  source: Record<string, unknown>,
  target: PackageJson,
  key: "name" | "version" | "main" | "module" | "types" | "typings",
): void {
  const value = source[key];
  if (typeof value === "string") target[key] = value;
}

function isTarget(value: unknown): value is PackageTarget {
  if (typeof value === "string" || value === null) return true;
  return isRecord(value) && Object.values(value).every(isTarget);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}
