import { analyzeEntry } from "./source-analysis.js";
import type { BuildResult } from "./types.js";

export function checkEntry(entryPath: string): Promise<BuildResult> {
  const frontend = analyzeEntry(entryPath);
  return Promise.resolve(
    frontend.module
      ? { exitCode: 0, diagnostics: [] }
      : { exitCode: 1, diagnostics: frontend.diagnostics },
  );
}
