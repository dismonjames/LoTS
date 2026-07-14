import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { compileFixture } from "../helpers/native.js";

test("cyclic imported let reads throw a catchable ReferenceError-like value", async () => {
  const directory = await mkdtemp(join(tmpdir(), "lots-tdz-"));
  try {
    await writeFile(
      join(directory, "a.ts"),
      'import { b } from "./b.js"; export let a = 1; export function readB(): number { return b; }',
      "utf8",
    );
    await writeFile(
      join(directory, "b.ts"),
      'import { a } from "./a.js"; try { console.log(a); } catch (error) { console.log(error.message); } export let b = 2;',
      "utf8",
    );
    await writeFile(
      join(directory, "main.ts"),
      'import { readB } from "./a.js"; console.log(readB());',
      "utf8",
    );
    assert.equal(
      await compileFixture(join(directory, "main.ts")),
      "Cannot access 'a' before initialization\n2\n",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
