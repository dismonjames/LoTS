import assert from "node:assert/strict";
import test from "node:test";
import { escapeCString, sanitizeCIdentifier, emitC } from "@lots/backend-c";
import { analyze } from "@lots/frontend";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("C identifier sanitization always uses an internal prefix", () => {
  assert.equal(sanitizeCIdentifier("while"), "lots_local_while");
  assert.equal(sanitizeCIdentifier("9-lives"), "lots_local__9_lives");
});

test("C string escaping handles quotes, slashes, controls, null, and UTF-8", () => {
  assert.equal(
    escapeCString('a"\\\n\r\t\0é'),
    'a\\"\\\\\\n\\r\\t\\000\\303\\251',
  );
});

test("C emission covers unary, binary, assignment, functions, branches, loops, and console output", async () => {
  const directory = await mkdtemp(join(tmpdir(), "lots-unit-"));
  try {
    const path = join(directory, "all.ts");
    await writeFile(
      path,
      `
function flip(value: boolean): boolean { return !value; }
let total = 1;
total = total + 2 * 3;
if (flip(false)) { total += 1; }
while (total < 9) { total++; }
for (let index = 0; index < 1; index++) { total -= 1; }
console.log(total);
`,
      "utf8",
    );
    const result = analyze(path);
    assert.deepEqual(result.diagnostics, []);
    assert.ok(result.module);
    const c = emitC(result.module);
    assert.match(c, /lots_fn_flip_1/u);
    assert.match(c, /if \(/u);
    assert.match(c, /while \(true\)/u);
    assert.match(c, /printf\("%\.15g/u);
    assert.match(c, /lots_internal_value_/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
