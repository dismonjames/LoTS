import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { compileFixture } from "../helpers/native.js";

test("package exports, imports aliases, patterns, and scoped packages compile", async () => {
  await mkdir(resolve(".build"), { recursive: true });
  const directory = await mkdtemp(join(resolve(".build"), "lots-packages-"));
  try {
    const entry = join(directory, "main.ts");
    await writeFile(
      entry,
      [
        'import { fixtureValue } from "lots-exports-fixture";',
        'import { branch } from "lots-exports-fixture/subpath";',
        'import { feature } from "lots-exports-fixture/features/one";',
        'import { scoped as root } from "@lots-fixtures/scoped";',
        'import { scoped as subpath } from "@lots-fixtures/scoped/subpath";',
        'import { addOne } from "lots-typed-fixture";',
        "console.log(fixtureValue());",
        "console.log(branch);",
        "console.log(feature);",
        "console.log(root);",
        "console.log(subpath);",
        "console.log(addOne(41));",
      ].join("\n"),
      "utf8",
    );
    assert.equal(
      await compileFixture(entry),
      "internal-lots\nsubpath-lots\none\nscoped-root\nscoped-subpath\n42\n",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the pinned published ESM package compiles and matches expected behavior", async () => {
  assert.equal(
    await compileFixture("examples/package-resolution/main.ts"),
    "true\nfalse\ntrue\n",
  );
});

test("the custom lots package condition is selected for native compilation", async () => {
  assert.equal(
    await compileFixture("examples/package-conditions/main.ts"),
    "lots\n",
  );
});
