import assert from "node:assert/strict";
import test from "node:test";
import { diagnosticFor } from "../helpers/native.js";

for (const [name, source, code] of [
  [
    "unknown without narrowing",
    `function f(v:unknown){ return v + 1; }`,
    "LOTS1001",
  ],
  ["loose equality", `const a:any=1; console.log(a == 1);`, "LOTS1030"],
  ["bitwise operator", `const a:any=1; console.log(a | 1);`, "LOTS1031"],
  ["eval", `console.log(eval("1"));`, "LOTS1040"],
  ["new Function", `const fn = new Function("return 1");`, "LOTS1041"],
  ["symbol", `const key = Symbol("x");`, "LOTS1032"],
  ["prototype mutation", `Object.setPrototypeOf({}, {});`, "LOTS1036"],
  ["define property", `Object.defineProperty({}, "x", {value:1});`, "LOTS1036"],
  ["getter", `const value = { get x() { return 1; } };`, "LOTS1026"],
  ["setter", `const value = { set x(v:number) {} };`, "LOTS1026"],
  ["Proxy", `const value = new Proxy({}, {});`, "LOTS1037"],
  ["class", `class Value {}`, "LOTS1020"],
  ["async", `async function value():Promise<void>{}`, "LOTS1017"],
  ["JSON options", `JSON.stringify({}, null);`, "LOTS1039"],
  [
    "array index delete",
    `const values:any[]=[1]; delete values[0];`,
    "LOTS1034",
  ],
] as const) {
  test(`dynamic diagnostic: ${name}`, async () => {
    const result = await diagnosticFor(source);
    assert.equal(result.exitCode, 1);
    assert.equal(
      result.diagnostics[0]?.code,
      code,
      JSON.stringify(result.diagnostics),
    );
  });
}
