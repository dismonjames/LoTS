import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildModuleGraph, type ModuleGraph } from "@lots/module-graph";
import { analyze } from "./frontend.js";
import type { FrontendResult } from "./types.js";

export interface ModuleFrontendResult extends FrontendResult {
  graph?: ModuleGraph;
}
export function analyzeModules(entryPath: string): ModuleFrontendResult {
  const bundled = buildModuleGraph(entryPath);
  if (bundled.diagnostics.length)
    return {
      diagnostics: bundled.diagnostics.map((message) => ({
        code: "LOTS5001",
        message,
      })),
    };
  const directory = mkdtempSync(join(tmpdir(), "lots-modules-"));
  const path = join(directory, "program.ts");
  try {
    writeFileSync(path, bundled.source, "utf8");
    return { ...analyze(path), graph: bundled.graph };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
