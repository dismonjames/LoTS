import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import ts from "typescript";
import { buildEntry, checkEntry } from "../../packages/cli/dist/compiler.js";
import { runProcess, discoverCompiler } from "@lots/backend-c";

async function compileAndRun(
  source: string,
): Promise<{ stdout: string; stderr: string; exitCode: number; c: string }> {
  const directory = await mkdtemp(join(tmpdir(), "lots-integration-"));
  try {
    const entry = join(directory, "program.ts");
    const output = join(directory, "bin", "program");
    await writeFile(entry, source, "utf8");
    const built = await buildEntry({
      entryPath: entry,
      outputPath: output,
      emitC: true,
      mode: "debug",
    });
    assert.deepEqual(built.diagnostics, []);
    assert.equal(built.exitCode, 0);
    const executed = await runProcess(output, []);
    return { ...executed, c: await readFile(`${output}.c`, "utf8") };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

for (const [name, source, stdout] of [
  [
    "hello world",
    "console.log('Hello from native LoTS');",
    "Hello from native LoTS\n",
  ],
  [
    "arithmetic",
    "console.log(2 + 3 * 4 - 6 / 2); console.log(17 % 5);",
    "11\n2\n",
  ],
  [
    "booleans",
    "let left = 3; let right = 4; console.log(true); console.log(false); console.log(left !== right);",
    "true\nfalse\ntrue\n",
  ],
  [
    "logical short-circuiting",
    "let n = 0; false && ++n > 0; true || ++n > 0; console.log(n);",
    "0\n",
  ],
  [
    "if else",
    "const n = 4; if (n >= 5) console.log('bad'); else console.log('good');",
    "good\n",
  ],
  ["while loop", "let n = 0; while (n < 3) { n++; } console.log(n);", "3\n"],
  [
    "for loop",
    "let n = 0; for (let i = 0; i < 4; i++) { n += i; } console.log(n);",
    "6\n",
  ],
  [
    "direct function call",
    "function add(a: number, b: number): number { return a + b; } console.log(add(7, 8));",
    "15\n",
  ],
  [
    "factorial",
    "function factorial(n: number): number { let value = 1; while (n > 1) { value *= n; n--; } return value; } console.log(factorial(10));",
    "3628800\n",
  ],
  [
    "compound assignment",
    "let n = 8; n += 4; n -= 2; n *= 3; n /= 5; let side = 1; side += side++; console.log(n); console.log(side);",
    "6\n2\n",
  ],
  [
    "prefix increment",
    "let n = 1; console.log(++n); console.log(n);",
    "2\n2\n",
  ],
  [
    "postfix increment",
    "let n = 1; console.log(n++); console.log(n);",
    "1\n2\n",
  ],
] as const) {
  test(`native integration: ${name}`, async () => {
    const result = await compileAndRun(source);
    assert.equal(result.exitCode, 0);
    assert.equal(result.stdout, stdout);
    assert.equal(result.stderr, "");
    assert.match(result.c, /int main\(void\)/u);
  });
}

for (const [name, fixture] of [
  ["object literal", "unsupported-object.ts"],
  ["array literal", "unsupported-array.ts"],
  ["arrow function", "unsupported-arrow.ts"],
] as const) {
  test(`Milestone 1 promotes former ${name} fixture`, async () => {
    const result = await checkEntry(
      join(process.cwd(), "tests", "fixtures", fixture),
    );
    assert.equal(result.exitCode, 0);
    assert.deepEqual(result.diagnostics, []);
  });
}

for (const [name, fixture] of [
  ["import", "unsupported-import.ts"],
  ["TypeScript type error", "type-error.ts"],
] as const) {
  test(`source rejection: ${name}`, async () => {
    const result = await checkEntry(
      join(process.cwd(), "tests", "fixtures", fixture),
    );
    assert.equal(result.exitCode, 1);
    assert.ok(result.diagnostics.length > 0);
  });
}

test("missing entry file is diagnosed", async () => {
  const result = await checkEntry(join(tmpdir(), "lots-definitely-missing.ts"));
  assert.equal(result.exitCode, 1);
  assert.equal(result.diagnostics[0]?.code, "LOTS1000");
});

test("missing compiler is injected without mutating PATH", async () => {
  assert.equal(await discoverCompiler({ PATH: "" }), undefined);
  const directory = await mkdtemp(join(tmpdir(), "lots-no-cc-"));
  try {
    const entry = join(directory, "input.ts");
    await writeFile(entry, "console.log(1);", "utf8");
    const result = await buildEntry({
      entryPath: entry,
      outputPath: join(directory, "out"),
      mode: "release",
      compiler: null,
    });
    assert.equal(result.exitCode, 3);
    assert.equal(result.diagnostics[0]?.code, "LOTS4001");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("directory output path is rejected", async () => {
  const directory = await mkdtemp(join(tmpdir(), "lots-output-"));
  try {
    const entry = join(directory, "input.ts");
    await writeFile(entry, "console.log(1);", "utf8");
    const result = await buildEntry({
      entryPath: entry,
      outputPath: directory,
      mode: "release",
    });
    assert.equal(result.exitCode, 1);
    assert.match(result.diagnostics[0]?.message ?? "", /directory/u);
    assert.equal((await stat(directory)).isDirectory(), true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("IEEE-754 edge cases and embedded null output are observable correctly", async () => {
  const result = await compileAndRun(`
console.log(1 / 0);
console.log(-1 / 0);
console.log(0 / 0);
console.log(-0);
console.log(-5 % 2);
console.log(0 === -0);
console.log((0 / 0) === (0 / 0));
console.log("a\\0b");
`);
  assert.equal(
    result.stdout,
    "Infinity\n-Infinity\nNaN\n-0\n-1\ntrue\nfalse\na\0b\n",
  );
});

test("supported output matches Node.js in a differential test", async () => {
  const source = `
function twice(value: number): number { return value * 2; }
let total = 0;
for (let index = 1; index <= 4; index++) { total += twice(index); }
console.log(total);
`;
  const native = await compileAndRun(source);
  const javascript = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const node = await runProcess(process.execPath, [
    "--input-type=module",
    "--eval",
    javascript,
  ]);
  assert.deepEqual(
    { stdout: native.stdout, stderr: native.stderr, exitCode: native.exitCode },
    { stdout: node.stdout, stderr: node.stderr, exitCode: node.exitCode },
  );
});
