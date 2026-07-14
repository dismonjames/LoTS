import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import {
  OfficialModuleResolver,
  compilerOptions,
  loadPackageJson,
  selectPackageTarget,
} from "@lots/module-resolver";

const importer = resolve("examples/package-resolution/main.ts");
const resolver = new OfficialModuleResolver(compilerOptions(importer));

test("validated package.json model and cache preserve supported fields", () => {
  const path = resolve(
    "tests/fixtures/packages/lots-exports-fixture/package.json",
  );
  const first = loadPackageJson(path);
  assert.equal(first?.name, "lots-exports-fixture");
  assert.equal(first?.version, "1.0.0");
  assert.equal(first, loadPackageJson(path));
});

test("package exports resolve root, exact subpath, pattern, and conditions", () => {
  const root = resolver.resolve("lots-exports-fixture", importer);
  assert.match(root.resolvedPath ?? "", /src\/index\.ts$/u);
  const subpath = resolver.resolve("lots-exports-fixture/subpath", importer);
  assert.match(subpath.resolvedPath ?? "", /subpath-lots\.ts$/u);
  assert.equal(subpath.selectedCondition, "lots");
  const pattern = resolver.resolve(
    "lots-exports-fixture/features/one",
    importer,
  );
  assert.match(pattern.resolvedPath ?? "", /features\/one\.ts$/u);
});

test("blocked and missing package exports produce deterministic diagnostics", () => {
  assert.match(
    resolver.resolve("lots-exports-fixture/blocked", importer).diagnostic ?? "",
    /blocked/u,
  );
  assert.match(
    resolver.resolve("lots-exports-fixture/missing", importer).diagnostic ?? "",
    /not exported/u,
  );
});

test("package imports and scoped package subpaths resolve in package scope", () => {
  const packageImporter = resolve(
    "tests/fixtures/packages/lots-exports-fixture/src/index.ts",
  );
  const internal = new OfficialModuleResolver(
    compilerOptions(packageImporter),
  ).resolve("#internal", packageImporter);
  assert.match(internal.resolvedPath ?? "", /src\/internal\.ts$/u);
  assert.equal(internal.selectedCondition, "lots");
  assert.match(
    resolver.resolve("@lots-fixtures/scoped", importer).resolvedPath ?? "",
    /scoped-package\/src\/index\.ts$/u,
  );
  assert.match(
    resolver.resolve("@lots-fixtures/scoped/subpath", importer).resolvedPath ??
      "",
    /scoped-package\/src\/subpath\.ts$/u,
  );
});

test("target validation rejects traversal and unsupported external targets", () => {
  assert.match(
    selectPackageTarget("./../outside.js", ".").diagnostic ?? "",
    /escapes package/u,
  );
  assert.match(
    selectPackageTarget("external-package", ".").diagnostic ?? "",
    /invalid package target/u,
  );
});

test("separate declarations retain a runtime entry and CommonJS is rejected", () => {
  const typed = resolver.resolve("lots-typed-fixture", importer);
  assert.match(typed.typeDeclarationPath ?? "", /index\.d\.ts$/u);
  assert.match(typed.resolvedPath ?? "", /index\.js$/u);
  assert.match(
    resolver.resolve("lots-commonjs-fixture", importer).diagnostic ?? "",
    /CommonJS runtime is not supported/u,
  );
});
