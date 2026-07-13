import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import ts from "typescript";
import { buildEntry, checkEntry } from "../../packages/cli/dist/compiler.js";

async function runNative(
  source: string,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<{ stdout: string; stderr: string; c: string }> {
  const directory = await mkdtemp(join(tmpdir(), "lots-managed-"));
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
    return {
      stdout: result.stdout,
      stderr: result.stderr,
      c: await readFile(`${output}.c`, "utf8"),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

for (const [name, source, expected] of [
  [
    "string variables, concatenation, equality, inequality, length, and empty string",
    `const empty = ""; const hello = "hello"; let world: string = "world";
     console.log(hello + " " + world); console.log(hello === "hello");
     console.log(world !== hello); console.log(empty.length);`,
    "hello world\ntrue\ntrue\n0\n",
  ],
  [
    "Vietnamese UTF-8 output and UTF-16 surrogate-pair length",
    `const text = "Xin chào Minh"; const face = "😀"; console.log(text); console.log(face.length);`,
    "Xin chào Minh\n2\n",
  ],
  [
    "array literal, empty typed array, length, indexed write, read, and push",
    `const empty: string[] = []; const values = [1, 2, 3]; values[1] = 20; values.push(4);
     empty.push("LoTS"); console.log(values.length); console.log(values[0]);
     console.log(values[1]); console.log(values[3]); console.log(empty[0]);`,
    "4\n1\n20\n4\nLoTS\n",
  ],
  [
    "nested arrays",
    `const values = [[1, 2], [3, 4]]; values[1][0] = 30; console.log(values[0][1]); console.log(values[1][0]);`,
    "2\n30\n",
  ],
  [
    "fixed object literal and mutation",
    `const user = { name: "Minh", score: 85, active: true }; user.score = 90;
     console.log(user.name); console.log(user.score); console.log(user.active);`,
    "Minh\n90\ntrue\n",
  ],
  [
    "nested objects containing arrays and strings",
    `const model = { owner: { name: "Minh" }, values: [1, 2] };
     model.values.push(3); console.log(model.owner.name); console.log(model.values[2]);`,
    "Minh\n3\n",
  ],
  [
    "closure returning closure and mutating a captured number",
    `function counter(start: number): () => number { let value = start; return () => { value++; return value; }; }
     const next = counter(10); console.log(next()); console.log(next());`,
    "11\n12\n",
  ],
  [
    "closure capturing a string",
    `function greeter(name: string): () => string { return () => "Hello, " + name; }
     const greet = greeter("Minh"); console.log(greet());`,
    "Hello, Minh\n",
  ],
  [
    "two closures sharing one captured mutable cell",
    `function pair(): Array<() => number> { let value = 0;
       const increment = () => { value++; return value; }; const read = () => value;
       return [increment, read]; }
     const functions = pair(); console.log(functions[0]()); console.log(functions[1]());`,
    "1\n1\n",
  ],
  [
    "closures stored in arrays and objects",
    `const base = 40; const add = () => base + 2; const list = [add]; const record = { run: add };
     console.log(list[0]()); console.log(record.run());`,
    "42\n42\n",
  ],
  [
    "basic throw and catch across a function boundary",
    `function fail(): void { throw "failed"; } try { fail(); } catch (error) { console.log(error); }`,
    "failed\n",
  ],
  [
    "rethrow and nested catch",
    `function fail(): void { try { throw "inner"; } catch (error) { throw error; } }
     try { try { fail(); } catch (error) { console.log(error); throw "outer"; } }
     catch (error) { console.log(error); }`,
    "inner\nouter\n",
  ],
  [
    "normal finally and finally during exception propagation",
    `try { console.log("normal"); } finally { console.log("finally one"); }
     try { try { throw "error"; } finally { console.log("cleanup"); } }
     catch (error) { console.log(error); }`,
    "normal\nfinally one\ncleanup\nerror\n",
  ],
  [
    "catchable array bounds error and minimal Error.message",
    `const values = [1]; try { console.log(values[-1]); } catch (error) { console.log(error.message); }
     try { throw new Error("custom"); } catch (error) { console.log(error.message); }`,
    "array index out of bounds\ncustom\n",
  ],
  [
    "cyclic object graph survives collection",
    `interface Node { value: number; next: Node | null }
     const node: Node = { value: 7, next: null }; node.next = node;
     for (let index = 0; index < 100; index++) { const garbage = "x" + "y"; }
     if (node.next !== null) { console.log(node.next.value); }`,
    "7\n",
  ],
  [
    "unreachable object and closure-environment cycles are collected",
    `interface Node { next: Node | null }
     function discardObject(): void { const node: Node = { next: null }; node.next = node; }
     function discardClosure(): void { const values: Array<() => number> = [];
       const read = () => values.length; values.push(read); }
     discardObject(); discardClosure(); console.log("cycles released");`,
    "cycles released\n",
  ],
] as const) {
  test(`managed native integration: ${name}`, async () => {
    const result = await runNative(source, {
      ...process.env,
      LOTS_GC_STRESS: "1",
    });
    assert.equal(result.stdout, expected);
    assert.match(result.c, /lots_runtime_init/u);
  });
}

test("managed semantics match Node.js differentially", async () => {
  const source = `function make(start: number): () => number { let value = start; return () => ++value; }
    const next = make(1); const object = { text: "Lo" + "TS", value: 1 }; object.value = next();
    const array = [object.value]; try { console.log(object.text); console.log(array[0]); }
    finally { console.log("done"); }`;
  const native = await runNative(source);
  const javascript = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const node = await new Promise<string>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--input-type=module", "--eval", javascript],
      {
        stdio: "pipe",
      },
    );
    let stdout = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.on("error", reject);
    child.on("close", () => resolve(stdout));
  });
  assert.equal(native.stdout, node);
});

test("GC statistics report repeated collections, reclaimed heap, and adaptive threshold", async () => {
  const result = await runNative(
    `for (let index = 0; index < 1000; index++) { const text = "temporary" + " text"; const values = [text]; }
     console.log("gc complete");`,
    { ...process.env, LOTS_GC_STRESS: "1", LOTS_GC_STATS: "1" },
  );
  assert.equal(result.stdout, "gc complete\n");
  assert.match(
    result.stderr,
    /LoTS GC: collections=[1-9][0-9]* allocated=[1-9][0-9]* live=0 freed=[1-9][0-9]* threshold=[1-9][0-9]*/u,
  );
});

for (const [name, source, code] of [
  [
    "computed object property",
    `const key = "x"; const value = { [key]: 1 };`,
    "LOTS1024",
  ],
  [
    "object spread",
    `const first = { x: 1 }; const second = { ...first };`,
    "LOTS1025",
  ],
  ["unsupported array method", `const values = [1]; values.pop();`, "LOTS1027"],
  ["unsupported class", `class Value {}`, "LOTS1020"],
  [
    "unsupported method syntax",
    `const value = { run() { return 1; } };`,
    "LOTS1026",
  ],
  [
    "dynamic property",
    `const value = { x: 1 }; const key = "x"; console.log(value[key]);`,
    "LOTS2001",
  ],
  ["lexical this", `const value = () => this;`, "LOTS1014"],
  [
    "arguments",
    `function value(): void { console.log(arguments); }`,
    "LOTS1015",
  ],
  [
    "return crossing finally",
    `function value(): number { try { return 1; } finally { console.log("x"); } }`,
    "LOTS1016",
  ],
  [
    "break crossing finally",
    `while (true) { try { break; } finally { console.log("x"); } }`,
    "LOTS1016",
  ],
  [
    "continue crossing finally",
    `while (true) { try { continue; } finally { console.log("x"); } }`,
    "LOTS1016",
  ],
  [
    "wrong closure arity",
    `const value = (n: number) => n; console.log(value());`,
    "LOTS2005",
  ],
  ["async function", `async function value(): Promise<void> {}`, "LOTS1017"],
  [
    "unsupported import",
    `import { value } from "./other.js"; console.log(value);`,
    "LOTS1002",
  ],
  ["unsupported any", `const value: any = 1; console.log(value);`, "LOTS2001"],
  [
    "unsupported unknown",
    `const value: unknown = 1; console.log(value);`,
    "LOTS2001",
  ],
] as const) {
  test(`managed diagnostic: ${name}`, async () => {
    const directory = await mkdtemp(join(tmpdir(), "lots-diagnostic-"));
    try {
      const path = join(directory, "input.ts");
      await writeFile(path, source, "utf8");
      const result = await checkEntry(path);
      assert.equal(result.exitCode, 1);
      assert.equal(result.diagnostics[0]?.code, code);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}
