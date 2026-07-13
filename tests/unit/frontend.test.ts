import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import ts from "typescript";
import { analyze, sourceSpan } from "@lots/frontend";

async function withSource(
  source: string,
  run: (path: string) => void | Promise<void>,
): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "lots-frontend-"));
  try {
    const path = join(directory, "input.ts");
    await writeFile(path, source, "utf8");
    await run(path);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("primitive annotations and inference become typed LoIR", async () => {
  await withSource(
    "const count = 2; let ready: boolean = true; console.log(count);",
    (path) => {
      const result = analyze(path);
      assert.ok(result.module);
      const first = result.module.entry.statements[0];
      const second = result.module.entry.statements[1];
      assert.equal(first?.kind, "variable");
      assert.equal(second?.kind, "variable");
      if (first?.kind === "variable" && second?.kind === "variable") {
        assert.equal(first.variable.type.kind, "number");
        assert.equal(second.variable.type.kind, "boolean");
        assert.equal(first.variable.id, "local_1");
        assert.equal(second.variable.id, "local_2");
        assert.notEqual(first.variable.cName, second.variable.cName);
      }
    },
  );
});

test("functions and parameters receive deterministic symbol IDs", async () => {
  await withSource(
    "function add(a: number, b: number): number { return a + b; } console.log(add(1, 2));",
    (path) => {
      const result = analyze(path);
      assert.ok(result.module);
      const fn = result.module.functions[0];
      assert.equal(fn?.id, "fn_1");
      assert.deepEqual(
        fn?.parameters.map((parameter) => parameter.id),
        ["param_1", "param_2"],
      );
      assert.equal(fn?.returnType.kind, "number");
    },
  );
});

test("source span conversion is one-based and precise", () => {
  const file = ts.createSourceFile(
    "sample.ts",
    "\nconst value = 1;",
    ts.ScriptTarget.Latest,
    true,
  );
  const statement = file.statements[0];
  assert.ok(statement);
  const span = sourceSpan(file, statement);
  assert.deepEqual(
    { line: span.line, column: span.column, length: span.length },
    { line: 2, column: 1, length: 16 },
  );
});

for (const [name, source] of [
  ["object literal", "const value = { x: 1 };"],
  ["array literal", "const value = [1, 2];"],
  ["arrow function", "const value = (n: number): number => n;"],
  ["general string", "const value = 'hello'; console.log(value);"],
] as const) {
  test(`Milestone 1 lowers ${name} into managed LoIR`, async () => {
    await withSource(source, (path) => {
      const result = analyze(path);
      assert.ok(result.module);
      assert.deepEqual(result.diagnostics, []);
    });
  });
}

test("imports are rejected before module resolution errors", async () => {
  await withSource(
    "import { x } from './missing.js'; console.log(x);",
    (path) => {
      const result = analyze(path);
      assert.equal(result.diagnostics[0]?.code, "LOTS1002");
      assert.match(
        result.diagnostics[0]?.message ?? "",
        /imports and exports/u,
      );
    },
  );
});

test("TypeScript type errors are retained as LoTS diagnostics", async () => {
  await withSource("const value: number = false;", (path) => {
    const result = analyze(path);
    assert.equal(result.diagnostics[0]?.code, "LOTS1001");
    assert.match(
      result.diagnostics[0]?.message ?? "",
      /Type 'boolean' is not assignable/u,
    );
  });
});
