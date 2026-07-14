import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildEntry } from "@lots/compiler";
import { runProcess } from "@lots/backend-c";

async function compile(entry: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "lots-module-test-"));
  try {
    const output = join(directory, "program");
    const result = await buildEntry({
      entryPath: entry,
      outputPath: output,
      mode: "release",
    });
    assert.equal(result.exitCode, 0, JSON.stringify(result.diagnostics));
    const run = await runProcess(output, [], "pipe");
    assert.equal(run.exitCode, 0);
    return run.stdout;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("named, default and mutable live imports compile as one native program", async () => {
  assert.equal(await compile("examples/modules/main.ts"), "value=30\n0\n1\n");
});

test("function declarations work across a cyclic module component", async () => {
  assert.equal(await compile("examples/module-cycle/main.ts"), "AB\n");
});
