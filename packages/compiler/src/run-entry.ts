import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runProcess } from "@lots/backend-c";
import { buildEntry } from "./build-entry.js";
import type { BuildResult } from "./types.js";

export async function runEntry(
  entryPath: string,
  mode: "debug" | "release",
): Promise<BuildResult> {
  const directory = await mkdtemp(join(tmpdir(), "lots-run-"));
  try {
    const built = await buildEntry({
      entryPath,
      outputPath: join(directory, "program"),
      mode,
      forceCleanup: true,
    });
    if (built.exitCode !== 0) return built;
    const executed = await runProcess(built.outputPath ?? "", [], "inherit");
    if (executed.exitCode === 0) return built;
    return {
      exitCode: 3,
      diagnostics: [
        {
          code: "LOTS4004",
          message: `native program exited with code ${executed.exitCode}${executed.signal ? ` (${executed.signal})` : ""}`,
        },
      ],
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
