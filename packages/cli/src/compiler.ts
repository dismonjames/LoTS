import { constants } from "node:fs";
import { access, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import {
  emitC,
  compileC,
  collectRuntimeFeatures,
  discoverCompiler,
  runProcess,
  type CCompiler,
  type RuntimeFeature,
} from "@lots/backend-c";
import { analyze } from "@lots/frontend";
import type { LotsDiagnostic } from "@lots/diagnostics";
import { runtimeSourceNames } from "@lots/runtime-core";

export interface BuildOptions {
  entryPath: string;
  outputPath?: string;
  emitC?: boolean;
  mode: "debug" | "release";
  compiler?: CCompiler | null;
  forceCleanup?: boolean;
  sanitize?: boolean;
}

export interface BuildResult {
  exitCode: 0 | 1 | 3;
  diagnostics: LotsDiagnostic[];
  outputPath?: string;
  cPath?: string;
}

export async function buildEntry(options: BuildOptions): Promise<BuildResult> {
  const entry = resolve(options.entryPath);
  const frontend = analyze(entry);
  if (!frontend.module)
    return { exitCode: 1, diagnostics: frontend.diagnostics };

  const defaultName = basename(entry, extname(entry));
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
    if (!compiler) {
      return {
        exitCode: 3,
        diagnostics: [
          {
            code: "LOTS4001",
            message: "no supported C compiler found; install clang or gcc",
          },
        ],
      };
    }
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
    const message = error instanceof Error ? error.message : String(error);
    return {
      exitCode: 1,
      diagnostics: [
        {
          code: "LOTS4003",
          message: `cannot write build output '${outputPath}': ${message}`,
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

const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));

function runtimeFiles(features: ReadonlySet<RuntimeFeature>): {
  sources: string[];
  includePaths: string[];
} {
  if (features.size === 0) return { sources: [], includePaths: [] };
  const sourceDirectory = join(repositoryRoot, "runtime", "platform", "src");
  const names = runtimeSourceNames(features);
  return {
    sources: names.map((name) => join(sourceDirectory, name)),
    includePaths: [join(repositoryRoot, "runtime", "platform", "include")],
  };
}

export function checkEntry(entryPath: string): Promise<BuildResult> {
  const frontend = analyze(resolve(entryPath));
  return Promise.resolve(
    frontend.module
      ? { exitCode: 0, diagnostics: [] }
      : { exitCode: 1, diagnostics: frontend.diagnostics },
  );
}

export async function runEntry(
  entryPath: string,
  mode: "debug" | "release",
): Promise<BuildResult> {
  const directory = await mkdtemp(join(tmpdir(), "lots-run-"));
  const outputPath = join(directory, "program");
  try {
    const built = await buildEntry({
      entryPath,
      outputPath,
      mode,
      forceCleanup: true,
    });
    if (built.exitCode !== 0) return built;
    const executed = await runProcess(outputPath, [], "inherit");
    if (executed.exitCode !== 0) {
      return {
        exitCode: 3,
        diagnostics: [
          {
            code: "LOTS4004",
            message: `native program exited with code ${executed.exitCode}${executed.signal ? ` (${executed.signal})` : ""}`,
          },
        ],
      };
    }
    return built;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function ensureOutputPath(
  outputPath: string,
  parent: string,
): Promise<void> {
  try {
    const info = await stat(outputPath);
    if (info.isDirectory()) throw new Error("output path is a directory");
    await access(outputPath, constants.W_OK);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "output path is a directory"
    )
      throw error;
    const code =
      typeof error === "object" && error && "code" in error
        ? error.code
        : undefined;
    if (code !== "ENOENT") throw error;
  }
  await access(parent, constants.W_OK);
}
