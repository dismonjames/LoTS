import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { analyze, analyzeModules, type FrontendResult } from "@lots/frontend";

export function analyzeEntry(entryPath: string): FrontendResult {
  const entry = resolve(entryPath);
  return isModuleEntry(entry) ? analyzeModules(entry) : analyze(entry);
}

function isModuleEntry(path: string): boolean {
  try {
    return /\b(?:import|export)\b/u.test(readFileSync(path, "utf8"));
  } catch {
    return false;
  }
}
