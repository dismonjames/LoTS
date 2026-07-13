import assert from "node:assert/strict";
import test from "node:test";
import { formatDiagnostic } from "@lots/diagnostics";

test("diagnostics include stable code, location, excerpt, and marker", () => {
  const formatted = formatDiagnostic({
    code: "LOTS1007",
    message: "unsupported syntax: object literal",
    location: {
      filePath: "/project/test.ts",
      line: 4,
      column: 16,
      length: 4,
      excerpt: "const value = { x: 1 };",
    },
  });
  assert.match(formatted, /^LOTS1007:/u);
  assert.match(formatted, /\/project\/test\.ts:4:16/u);
  assert.match(formatted, /\^\^\^\^/u);
});
