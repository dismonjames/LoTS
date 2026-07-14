import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { discoverCompiler } from "@lots/backend-c";
import { buildEntry } from "@lots/compiler";

const enabled = process.env.LOTS_SANITIZE === "1";

test(
  "AddressSanitizer and UndefinedBehaviorSanitizer runtime suite",
  { skip: enabled ? false : "run through npm run test:native-sanitize" },
  async () => {
    const compiler = await discoverCompiler();
    assert.equal(
      compiler?.name,
      "clang",
      "clang is required for sanitizer verification",
    );
    const fixtures = [
      `const values = [1, 2]; values.push(3); values[0] = 10; console.log(values[2]);`,
      `const nested = { owner: { name: "Minh" }, values: [1] }; nested.values.push(2); console.log(nested.owner.name);`,
      `function make(): () => number { let value = 0; return () => ++value; } const next = make(); console.log(next());`,
      `try { throw "failure"; } catch (error) { console.log(error); } finally { console.log("cleanup"); }`,
      `interface Node { next: Node | null } const node: Node = { next: null }; node.next = node; console.log("cycle");`,
      `for (let index = 0; index < 500; index++) { const text = "garbage" + " text"; const values = [text]; const object = { values }; } console.log("stress");`,
      `const a:any=8; const b:any=2; console.log(a+b); console.log(a/b);`,
      `const values:any[]=[1,"two",true,null]; values.push({active:true}); console.log(values[4].active);`,
      `const object:any={fixed:1}; object.a=2; object.b=3; object.c=4; delete object.a; console.log(object.c);`,
      `const fn:any=(n:number)=>n+1; console.log(fn(10)); try { const bad:any=1; bad(); } catch(error) { console.log(error.message); }`,
      `const value:any=JSON.parse("{\\"items\\":[1,2],\\"ok\\":true}"); console.log(JSON.stringify(value));`,
      `const cycle:any={}; cycle.self=cycle; try { JSON.stringify(cycle); } catch(error) { console.log(error.message); }`,
    ];
    const directory = await mkdtemp(join(tmpdir(), "lots-sanitize-"));
    try {
      for (const [index, source] of fixtures.entries()) {
        const entry = join(directory, `fixture-${index}.ts`);
        const output = join(directory, `fixture-${index}`);
        await writeFile(entry, source, "utf8");
        const built = await buildEntry({
          entryPath: entry,
          outputPath: output,
          mode: "debug",
          compiler,
          sanitize: true,
        });
        assert.equal(built.exitCode, 0, JSON.stringify(built.diagnostics));
        const execution = await new Promise<{ code: number; stderr: string }>(
          (resolve, reject) => {
            const child = spawn(output, [], {
              env: {
                ...process.env,
                LOTS_GC_STRESS: "1",
                ASAN_OPTIONS: "detect_leaks=1:halt_on_error=1",
                UBSAN_OPTIONS: "halt_on_error=1",
              },
              stdio: "pipe",
            });
            let stderr = "";
            child.stderr.on(
              "data",
              (chunk: Buffer) => (stderr += chunk.toString()),
            );
            child.on("error", reject);
            child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
          },
        );
        assert.equal(execution.code, 0, execution.stderr);
        assert.doesNotMatch(
          execution.stderr,
          /AddressSanitizer|runtime error:/u,
        );
      }
      const moduleEntries = [
        "examples/modules/main.ts",
        "examples/module-cycle/main.ts",
        "examples/package-resolution/main.ts",
        "tests/fixtures/module-sanitize/main.ts",
      ];
      for (const [index, entry] of moduleEntries.entries()) {
        const output = join(directory, `module-${index}`);
        const built = await buildEntry({
          entryPath: entry,
          outputPath: output,
          mode: "debug",
          compiler,
          sanitize: true,
        });
        assert.equal(built.exitCode, 0, JSON.stringify(built.diagnostics));
        const execution = await new Promise<{ code: number; stderr: string }>(
          (resolve, reject) => {
            const child = spawn(output, [], {
              env: {
                ...process.env,
                LOTS_GC_STRESS: "1",
                ASAN_OPTIONS: "detect_leaks=1:halt_on_error=1",
                UBSAN_OPTIONS: "halt_on_error=1",
              },
              stdio: "pipe",
            });
            let stderr = "";
            child.stderr.on(
              "data",
              (chunk: Buffer) => (stderr += chunk.toString()),
            );
            child.on("error", reject);
            child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
          },
        );
        assert.equal(execution.code, 0, execution.stderr);
        assert.doesNotMatch(
          execution.stderr,
          /AddressSanitizer|runtime error:/u,
        );
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
);
