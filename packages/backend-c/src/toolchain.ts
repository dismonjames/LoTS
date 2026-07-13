import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { spawn } from "node:child_process";

export interface CCompiler {
  name: "clang" | "gcc";
  path: string;
}
export interface ProcessResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  signal: NodeJS.Signals | null;
}
export interface CompileCOptions {
  sourcePath: string;
  outputPath: string;
  mode: "debug" | "release";
  compiler?: CCompiler;
  runtimeSources?: readonly string[];
  includePaths?: readonly string[];
  sanitize?: boolean;
}

export async function discoverCompiler(
  environment: NodeJS.ProcessEnv = process.env,
): Promise<CCompiler | undefined> {
  const forced = environment.LOTS_CC;
  if (forced) {
    if (await executable(forced))
      return { name: forced.includes("gcc") ? "gcc" : "clang", path: forced };
    return undefined;
  }
  for (const name of ["clang", "gcc"] as const) {
    for (const directory of (environment.PATH ?? "")
      .split(delimiter)
      .filter(Boolean)) {
      const path = join(directory, name);
      if (await executable(path)) return { name, path };
    }
  }
  return undefined;
}

export async function compileC(
  options: CompileCOptions,
): Promise<ProcessResult> {
  const compiler = options.compiler ?? (await discoverCompiler());
  if (!compiler)
    return {
      exitCode: 127,
      stdout: "",
      stderr: "no supported C compiler found (tried clang, gcc)",
      signal: null,
    };
  const modeFlags =
    options.mode === "release" ? ["-O2", "-DNDEBUG"] : ["-O0", "-g"];
  const sanitizerFlags = options.sanitize
    ? ["-fsanitize=address,undefined", "-fno-omit-frame-pointer"]
    : [];
  const includes = (options.includePaths ?? []).flatMap((path) => ["-I", path]);
  return runProcess(compiler.path, [
    "-std=c11",
    ...modeFlags,
    ...sanitizerFlags,
    "-Wall",
    "-Wextra",
    "-Wpedantic",
    ...includes,
    options.sourcePath,
    ...(options.runtimeSources ?? []),
    "-lm",
    "-o",
    options.outputPath,
  ]);
}

export function runProcess(
  command: string,
  args: readonly string[],
  stdio: "pipe" | "inherit" = "pipe",
): Promise<ProcessResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio });
    let stdout = "";
    let stderr = "";
    if (stdio === "pipe") {
      if (child.stdout)
        child.stdout.on("data", (chunk: Buffer) => {
          stdout += chunk.toString();
        });
      if (child.stderr)
        child.stderr.on("data", (chunk: Buffer) => {
          stderr += chunk.toString();
        });
    }
    child.on("error", (error) =>
      resolve({
        exitCode: 127,
        stdout,
        stderr: `${stderr}${error.message}`,
        signal: null,
      }),
    );
    child.on("close", (code, signal) =>
      resolve({ exitCode: code ?? (signal ? 128 : 1), stdout, stderr, signal }),
    );
  });
}

async function executable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
