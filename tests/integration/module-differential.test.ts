import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { compileFixture } from "../helpers/native.js";

async function runNode(entry: string): Promise<string> {
  return await new Promise((resolveOutput, reject) => {
    const child = spawn(process.execPath, [entry], { stdio: "pipe" });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolveOutput(stdout)
        : reject(new Error(stderr || `Node exited ${code}`)),
    );
  });
}

test("static ESM imports, re-exports, namespaces, live bindings and order match Node", async () => {
  await mkdir(resolve(".build"), { recursive: true });
  const directory = await mkdtemp(
    join(resolve(".build"), "lots-differential-"),
  );
  try {
    const files: Record<string, string> = {
      "counter.mjs": [
        'console.log("counter-init");',
        "export let count = 0;",
        "export function increment() { count++; }",
        'export default function format(value) { return "value=" + value; }',
      ].join("\n"),
      "barrel.mjs": [
        'export * from "./counter.mjs";',
        'export { default as format } from "./counter.mjs";',
      ].join("\n"),
      "main.mjs": [
        'import { count, increment, format } from "./barrel.mjs";',
        'import * as values from "./barrel.mjs";',
        "console.log(format(count));",
        "increment();",
        "console.log(count);",
        "console.log(values.count);",
      ].join("\n"),
    };
    await Promise.all(
      Object.entries(files).map(([name, source]) =>
        writeFile(join(directory, name), source, "utf8"),
      ),
    );
    const entry = join(directory, "main.mjs");
    assert.equal(await compileFixture(entry), await runNode(entry));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the published ESM package behavior matches Node", async () => {
  const entry = resolve("examples/package-resolution/main.ts");
  assert.equal(await compileFixture(entry), await runNode(entry));
});
