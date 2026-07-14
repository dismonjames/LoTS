import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { collectRuntimeFeatures, emitC } from "@lots/backend-c";
import { analyze } from "@lots/frontend";

async function lower(source: string) {
  const directory = await mkdtemp(join(tmpdir(), "lots-dynamic-unit-"));
  try {
    const path = join(directory, "input.ts");
    await writeFile(path, source, "utf8");
    const result = analyze(path);
    assert.deepEqual(result.diagnostics, []);
    assert.ok(result.module);
    return result.module;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function expressionKinds(
  value: unknown,
  result = new Set<string>(),
): Set<string> {
  if (value === null || typeof value !== "object") return result;
  if (Array.isArray(value)) {
    value.forEach((item) => expressionKinds(item, result));
    return result;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.kind === "string") result.add(record.kind);
  Object.values(record).forEach((item) => expressionKinds(item, result));
  return result;
}

test("dynamic types map without conflating any, unknown, null and undefined", async () => {
  const module =
    await lower(`let a:any=1; const u:unknown="x"; const n=null; const d=undefined;
    function union(value:string|number):void { console.log(typeof value); }`);
  const variables = module.entry.statements.filter(
    (item) => item.kind === "variable",
  );
  assert.deepEqual(
    variables.map((item) => item.variable.type.kind),
    ["any", "unknown", "null", "undefined"],
  );
  assert.equal(module.functions[0]?.parameters[0]?.type.kind, "union");
});

test("frontend emits explicit boxed native dynamic operations", async () => {
  const module = await lower(`const object:any={}; const key="x"; object[key]=1;
    console.log(object[key] + 2); console.log(delete object[key]); console.log(key in object);
    const fn:any=(n:number)=>n+1; console.log(fn(2)); console.log(Array.isArray([]));`);
  const kinds = expressionKinds(module);
  for (const kind of [
    "dynamic-set",
    "dynamic-property",
    "dynamic-binary",
    "dynamic-delete",
    "dynamic-in",
    "dynamic-call",
    "type-test",
  ])
    assert.ok(kinds.has(kind), kind);
});

test("typeof narrowing emits checked unboxing", async () => {
  const module = await lower(`function inspect(value:unknown):void {
    if(typeof value==="number") console.log(value+1); }`);
  const kinds = expressionKinds(module);
  assert.ok(kinds.has("dynamic-unary"));
  assert.ok(kinds.has("checked-unbox"));
});

test("JSON lowering and runtime dependency order are deterministic", async () => {
  const module = await lower(
    `const value:any=JSON.parse("{}"); console.log(JSON.stringify(value));`,
  );
  assert.ok(expressionKinds(module).has("json"));
  assert.deepEqual(
    [...collectRuntimeFeatures(module)],
    [
      "core",
      "json",
      "string",
      "object",
      "exception",
      "type-error",
      "array",
      "dynamic",
      "dynamic-object",
    ],
  );
  assert.equal(emitC(module), emitC(module));
});

test("backend uses checked helpers and roots allocating dynamic values", async () => {
  const module = await lower(
    `function add(a:any,b:any):any{return a+b;} console.log(add("a",1));`,
  );
  const c = emitC(module);
  assert.match(c, /lots_value_binary/);
  assert.match(c, /lots_root_push/);
  assert.doesNotMatch(c, /reinterpret|memcpy\s*\([^)]*LotsValue/u);
});
