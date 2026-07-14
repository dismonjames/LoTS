import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildModuleGraph } from "@lots/module-graph";

test("unused literal exports are removed while used bindings and effects remain", async () => {
  const directory = await mkdtemp(join(tmpdir(), "lots-shaking-"));
  try {
    await writeFile(
      join(directory, "library.ts"),
      [
        "export const used = 1;",
        "export const unused = 2;",
        `export const effect = JSON.parse('{"ok":true}');`,
        'console.log("effect");',
      ].join("\n"),
      "utf8",
    );
    await writeFile(
      join(directory, "main.ts"),
      'import { used } from "./library.js"; console.log(used);',
      "utf8",
    );
    const result = buildModuleGraph(join(directory, "main.ts"));
    assert.deepEqual(result.diagnostics, []);
    assert.ok(
      result.graph.shaking?.removedPureExports.some((item) =>
        item.endsWith(":unused"),
      ),
    );
    assert.ok(
      result.graph.shaking?.retainedExports.some((item) =>
        item.endsWith(":used"),
      ),
    );
    assert.ok((result.graph.shaking?.retainedSideEffectStatements ?? 0) >= 2);
    assert.doesNotMatch(result.source, /lots_module_\d+_unused/u);
    assert.match(result.source, /JSON\.parse/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("type-only imports create no runtime graph edge", async () => {
  const directory = await mkdtemp(join(tmpdir(), "lots-type-edge-"));
  try {
    await writeFile(
      join(directory, "types.ts"),
      "export type Name = string;",
      "utf8",
    );
    await writeFile(
      join(directory, "main.ts"),
      'import type { Name } from "./types.js"; const value: Name = "LoTS"; console.log(value);',
      "utf8",
    );
    const result = buildModuleGraph(join(directory, "main.ts"));
    assert.equal(result.graph.modules.length, 1);
    assert.equal(result.graph.modules[0]?.edges.length, 0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
