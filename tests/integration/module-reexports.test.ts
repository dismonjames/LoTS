import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildModuleGraph } from "@lots/module-graph";
import { compileFixture } from "../helpers/native.js";

async function fixture(
  files: Record<string, string>,
  action: (entry: string) => Promise<void>,
): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "lots-reexport-"));
  try {
    await Promise.all(
      Object.entries(files).map(([name, source]) =>
        writeFile(join(directory, name), source, "utf8"),
      ),
    );
    await action(join(directory, "main.ts"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("named, renamed, and chained re-exports preserve live binding identity", async () => {
  await fixture(
    {
      "source.ts":
        "export let value = 1; export function update(): void { value = 2; }",
      "middle.ts": 'export { value as renamed, update } from "./source.js";',
      "barrel.ts": 'export { renamed as final, update } from "./middle.js";',
      "main.ts":
        'import { final, update } from "./barrel.js"; console.log(final); update(); console.log(final);',
    },
    async (entry) => assert.equal(await compileFixture(entry), "1\n2\n"),
  );
});

test("export star excludes default and explicit exports take precedence", async () => {
  await fixture(
    {
      "a.ts": "export const value = 1; export default 9;",
      "b.ts": "export const value = 2;",
      "barrel.ts":
        'export * from "./a.js"; export * from "./b.js"; export { value } from "./a.js";',
      "main.ts": 'import { value } from "./barrel.js"; console.log(value);',
    },
    async (entry) => assert.equal(await compileFixture(entry), "1\n"),
  );
});

test("duplicate star paths to one origin are valid and distinct origins are ambiguous", async () => {
  await fixture(
    {
      "origin.ts": "export const value = 1;",
      "a.ts": 'export * from "./origin.js";',
      "b.ts": 'export * from "./origin.js";',
      "barrel.ts": 'export * from "./a.js"; export * from "./b.js";',
      "main.ts": 'import { value } from "./barrel.js"; console.log(value);',
    },
    async (entry) => assert.equal(await compileFixture(entry), "1\n"),
  );
  await fixture(
    {
      "a.ts": "export const value = 1;",
      "b.ts": "export const value = 2;",
      "barrel.ts": 'export * from "./a.js"; export * from "./b.js";',
      "main.ts": 'import { value } from "./barrel.js"; console.log(value);',
    },
    (entry) => {
      assert.match(
        buildModuleGraph(entry).diagnostics.join("\n"),
        /ambiguous star export 'value'/u,
      );
      return Promise.resolve();
    },
  );
});

test("static namespace access follows re-exports", async () => {
  await fixture(
    {
      "source.ts":
        "export let value = 3; export function update(): void { value++; } export default function add(a: number): number { return a + value; }",
      "barrel.ts":
        'export * from "./source.js"; export { default } from "./source.js";',
      "main.ts":
        'import * as values from "./barrel.js"; console.log(values.value); values.update(); console.log(values.value); console.log(values.default(1));',
    },
    async (entry) => assert.equal(await compileFixture(entry), "3\n4\n5\n"),
  );
});

test("cyclic and type-only re-export graphs terminate without runtime type edges", async () => {
  await fixture(
    {
      "a.ts": 'export const value = 7; export * from "./b.js";',
      "b.ts": 'export * from "./a.js";',
      "barrel.ts":
        'export type { Value } from "./types.js"; export * from "./b.js";',
      "types.ts": "export type Value = number;",
      "main.ts": 'import { value } from "./barrel.js"; console.log(value);',
    },
    async (entry) => {
      assert.equal(await compileFixture(entry), "7\n");
      assert.equal(buildModuleGraph(entry).graph.modules.length, 4);
    },
  );
});

test("namespace indexing, mutation, and deletion are diagnosed", async () => {
  for (const expression of [
    'console.log(values["value"]);',
    "values.value = 2;",
    "delete values.value;",
  ])
    await fixture(
      {
        "values.ts": "export let value = 1;",
        "main.ts": `import * as values from "./values.js"; ${expression}`,
      },
      (entry) => {
        assert.notEqual(buildModuleGraph(entry).diagnostics.length, 0);
        return Promise.resolve();
      },
    );
});
