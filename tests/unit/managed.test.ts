import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  collectRuntimeFeatures,
  deterministicShapeSymbol,
  emitC,
  utf16CodeUnits,
} from "@lots/backend-c";
import { analyze } from "@lots/frontend";
import { runtimeAbi, runtimeSourceNames } from "@lots/runtime-core";

async function moduleFor(source: string) {
  const directory = await mkdtemp(join(tmpdir(), "lots-managed-unit-"));
  const path = join(directory, "input.ts");
  await writeFile(path, source, "utf8");
  const result = analyze(path);
  await rm(directory, { recursive: true, force: true });
  assert.deepEqual(result.diagnostics, []);
  assert.ok(result.module);
  return result.module;
}

test("managed type mapping and aggregate LoIR lowering", async () => {
  const module = await moduleFor(`
    const text: string = "hello";
    const values: string[] = [text]; values.push("world"); values[0] = "LoTS";
    const object = { text, values }; object.text = values[0];
    console.log(object.text.length);
  `);
  const variables = module.entry.statements.filter(
    (statement) => statement.kind === "variable",
  );
  assert.deepEqual(
    variables.map((statement) => statement.variable.type.kind),
    ["string", "array", "object"],
  );
  assert.equal(module.shapes.length, 1);
  assert.deepEqual(
    module.shapes[0]?.properties.map((property) => property.name),
    ["text", "values"],
  );
  assert.ok(
    module.entry.statements.some(
      (statement) => statement.kind === "index-assignment",
    ),
  );
  assert.ok(
    module.entry.statements.some(
      (statement) => statement.kind === "property-assignment",
    ),
  );
});

test("equivalent object layouts reuse deterministic shape metadata", async () => {
  const module = await moduleFor(
    `const first = { x: 1, text: "a" }; const second = { x: 2, text: "b" }; console.log(second.x);`,
  );
  assert.equal(module.shapes.length, 1);
  const shape = module.shapes[0];
  assert.ok(shape);
  assert.equal(deterministicShapeSymbol(shape), "lots_shape_1");
});

test("nested closure analysis discovers shared mutable capture cells", async () => {
  const module = await moduleFor(`
    function pair(): Array<() => number> { let value = 0;
      const increment = () => ++value; const read = () => value; return [increment, read]; }
    const result = pair(); console.log(result[0]());
  `);
  const closures = module.functions.filter((fn) => fn.closure);
  assert.equal(closures.length, 2);
  assert.equal(
    closures[0]?.captures[0]?.symbolId,
    closures[1]?.captures[0]?.symbolId,
  );
  assert.equal(closures[0]?.captures[0]?.source.captured, true);
  assert.equal(closures[0]?.parameters.length, 0);
});

test("throw, catch, finally, and indirect calls are explicit LoIR nodes", async () => {
  const module = await moduleFor(`
    const fail = () => { throw "failed"; };
    try { fail(); } catch (error) { console.log(error); } finally { console.log("done"); }
  `);
  assert.ok(
    module.entry.statements.some((statement) => statement.kind === "try"),
  );
  assert.ok(
    module.functions[0]?.body.statements.some(
      (statement) => statement.kind === "throw",
    ),
  );
  const tryNode = module.entry.statements.find(
    (statement) => statement.kind === "try",
  );
  assert.equal(tryNode?.kind, "try");
  if (tryNode?.kind === "try") {
    assert.equal(tryNode.catchVariable?.type.kind, "value");
    assert.ok(tryNode.finallyBlock);
  }
});

test("UTF-16 literals preserve code units rather than code points", () => {
  assert.deepEqual(utf16CodeUnits("A😀"), [0x0041, 0xd83d, 0xde00]);
});

test("backend emits deterministic roots, shapes, closures, bounds, and exception frames", async () => {
  const module = await moduleFor(`
    const values = [{ text: "a" }]; const read = () => values[0].text;
    try { console.log(read()); } catch (error) { console.log(error); }
  `);
  const first = emitC(module);
  const second = emitC(module);
  assert.equal(first, second);
  assert.match(first, /static const LotsShape lots_shape_1/u);
  assert.match(first, /lots_root_push/u);
  assert.match(first, /lots_closure_new/u);
  assert.match(first, /lots_array_get/u);
  assert.match(first, /LotsExceptionFrame/u);
});

test("runtime feature collection selects only required feature families", async () => {
  const stringModule = await moduleFor(
    `const text = "hello"; console.log(text);`,
  );
  assert.deepEqual([...collectRuntimeFeatures(stringModule)].sort(), [
    "core",
    "string",
  ]);
  assert.deepEqual(runtimeSourceNames(new Set(["core", "string"])), [
    "runtime.c",
    "gc.c",
    "string.c",
    "object.c",
  ]);
  assert.equal(runtimeAbi.rootPush, "lots_root_push");
});
