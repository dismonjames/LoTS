import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEntry, checkEntry } from "@lots/compiler";
import ts from "typescript";

export async function runNative(
  source: string,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<{ stdout: string; stderr: string; c: string }> {
  const directory = await mkdtemp(join(tmpdir(), "lots-dynamic-test-"));
  try {
    const entry = join(directory, "program.ts");
    const output = join(directory, "program");
    await writeFile(entry, source, "utf8");
    const built = await buildEntry({
      entryPath: entry,
      outputPath: output,
      emitC: true,
      mode: "debug",
    });
    assert.equal(built.exitCode, 0, JSON.stringify(built.diagnostics));
    const result = await new Promise<{
      stdout: string;
      stderr: string;
      code: number;
    }>((resolve, reject) => {
      const child = spawn(output, [], { env: environment, stdio: "pipe" });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
      child.on("error", reject);
      child.on("close", (code) => resolve({ stdout, stderr, code: code ?? 1 }));
    });
    assert.equal(result.code, 0, result.stderr);
    return { ...result, c: await readFile(`${output}.c`, "utf8") };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function diagnosticFor(source: string) {
  const directory = await mkdtemp(join(tmpdir(), "lots-dynamic-diagnostic-"));
  try {
    const entry = join(directory, "program.ts");
    await writeFile(entry, source, "utf8");
    return await checkEntry(entry);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function compileFixture(entryPath: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "lots-fixture-test-"));
  try {
    const output = join(directory, "program");
    const built = await buildEntry({
      entryPath,
      outputPath: output,
      mode: "release",
    });
    assert.equal(built.exitCode, 0, JSON.stringify(built.diagnostics));
    return await new Promise<string>((resolve, reject) => {
      const child = spawn(output, [], { stdio: "pipe" });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
      child.on("error", reject);
      child.on("close", (code) =>
        code === 0
          ? resolve(stdout)
          : reject(new Error(stderr || `native fixture exited ${code}`)),
      );
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function runWithNode(source: string): Promise<string> {
  const javascript = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  }).outputText;
  return await new Promise<string>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--input-type=module", "--eval", javascript],
      {
        stdio: "pipe",
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve(stdout)
        : reject(new Error(stderr || `Node exited ${code}`)),
    );
  });
}
