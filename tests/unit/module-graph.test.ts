import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { buildModuleGraph, findComponents } from "@lots/module-graph";
import { OfficialModuleResolver, compilerOptions } from "@lots/module-resolver";

test("relative .js specifiers resolve to TypeScript and canonical modules are unique", () => {
  const entry = resolve("examples/modules/main.ts");
  const result = buildModuleGraph(entry);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.graph.modules.length, 4);
  assert.equal(
    new Set(result.graph.modules.map((module) => module.path)).size,
    4,
  );
});

test("cycle analysis returns one component for the function cycle", () => {
  const result = buildModuleGraph(resolve("examples/module-cycle/main.ts"));
  assert.ok(
    result.graph.components.some((component) => component.length === 2),
  );
  assert.deepEqual(
    findComponents(result.graph.modules),
    result.graph.components,
  );
});

test("official resolver reports deterministic runtime source metadata", () => {
  const importer = resolve("examples/modules/main.ts");
  const result = new OfficialModuleResolver(compilerOptions(importer)).resolve(
    "./math.js",
    importer,
  );
  assert.equal(result.sourceKind, "ts");
  assert.match(result.resolvedPath ?? "", /math\.ts$/u);
});
