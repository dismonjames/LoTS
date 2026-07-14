import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import {
  collectRuntimeFeatures,
  compileC,
  discoverCompiler,
  emitC,
} from "@lots/backend-c";
import { ensureOutputPath } from "./output-path.js";
import { runtimeFiles } from "./runtime-files.js";
import { analyzeEntry } from "./source-analysis.js";
import type { BuildOptions, BuildResult } from "./types.js";

export async function buildEntry(options: BuildOptions): Promise<BuildResult> {
  const entry = resolve(options.entryPath);
  const frontend = analyzeEntry(entry);
  if (!frontend.module)
    return { exitCode: 1, diagnostics: frontend.diagnostics };

  const baseName = basename(entry, extname(entry));
  const defaultName =
    baseName === "main" ? `${basename(dirname(entry))}-main` : baseName;
  const outputPath = resolve(
    options.outputPath ?? join(process.cwd(), "dist", defaultName),
  );
  const parent = dirname(outputPath);
  let temporaryDirectory: string | undefined;
  let cPath: string | undefined;
  let succeeded = false;
  let preserveTemporary = false;
  try {
    await mkdir(parent, { recursive: true });
    await ensureOutputPath(outputPath, parent);
    if (options.emitC) cPath = `${outputPath}.c`;
    else {
      temporaryDirectory = await mkdtemp(join(tmpdir(), "lots-"));
      cPath = join(temporaryDirectory, `${defaultName}.c`);
    }
    await writeFile(cPath, emitC(frontend.module), "utf8");
    const runtime = runtimeFiles(collectRuntimeFeatures(frontend.module));
    const compiler =
      options.compiler === null
        ? undefined
        : (options.compiler ?? (await discoverCompiler()));
    if (!compiler)
      return {
        exitCode: 3,
        diagnostics: [
          {
            code: "LOTS4001",
            message: "no supported C compiler found; install clang or gcc",
          },
        ],
      };
    const compiled = await compileC({
      sourcePath: cPath,
      outputPath,
      mode: options.mode,
      compiler,
      runtimeSources: runtime.sources,
      includePaths: runtime.includePaths,
      sanitize: options.sanitize ?? process.env.LOTS_SANITIZE === "1",
    });
    if (compiled.exitCode !== 0) {
      await rm(outputPath, { force: true });
      const notes = [compiled.stderr.trim(), compiled.stdout.trim()].filter(
        Boolean,
      );
      if (
        temporaryDirectory &&
        options.mode === "debug" &&
        !options.forceCleanup
      ) {
        preserveTemporary = true;
        notes.push(`debug artifacts preserved at ${temporaryDirectory}`);
      }
      return {
        exitCode: 3,
        diagnostics: [
          {
            code: "LOTS4002",
            message: `${compiler.name} failed with exit code ${compiled.exitCode}`,
            notes,
          },
        ],
      };
    }
    succeeded = true;
    const result: BuildResult = { exitCode: 0, diagnostics: [], outputPath };
    if (options.emitC) result.cPath = cPath;
    return result;
  } catch (error) {
    return {
      exitCode: 1,
      diagnostics: [
        {
          code: "LOTS4003",
          message: `cannot write build output '${outputPath}': ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    };
  } finally {
    if (temporaryDirectory && !preserveTemporary)
      await rm(temporaryDirectory, { recursive: true, force: true });
    if (
      !succeeded &&
      cPath &&
      options.emitC &&
      (options.mode === "release" || options.forceCleanup)
    )
      await rm(cPath, { force: true });
  }
}
