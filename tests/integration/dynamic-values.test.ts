import assert from "node:assert/strict";
import test from "node:test";
import { runNative, runWithNode } from "../helpers/native.js";

for (const [name, source, expected] of [
  [
    "any reassignment preserves primitive and heap tags",
    `let value: any = 1; console.log(value); value = "text"; console.log(value);
     value = null; console.log(value); value = undefined; console.log(value);`,
    "1\ntext\nnull\nundefined\n",
  ],
  [
    "unknown narrows through typeof",
    `function show(value: unknown): void { if (typeof value === "number") console.log(value + 1);
     else if (typeof value === "string") console.log(value.length); else console.log("other"); }
     show(4); show("LoTS"); show(false);`,
    "5\n4\nother\n",
  ],
  [
    "typeof covers every supported category",
    `const fn: any = () => 1; const values: any[] = [undefined, null, true, 1, "x", {}, [], fn];
     for (let i = 0; i < values.length; i++) console.log(typeof values[i]);`,
    "undefined\nobject\nboolean\nnumber\nstring\nobject\nobject\nfunction\n",
  ],
  [
    "dynamic truthiness follows JavaScript rules",
    `const values: any[] = [undefined, null, false, true, 0, -0, 0/0, 2, "", "x", {}, []];
     for (let i = 0; i < values.length; i++) { if (values[i]) console.log(true); else console.log(false); }`,
    "false\nfalse\nfalse\ntrue\nfalse\nfalse\nfalse\ntrue\nfalse\ntrue\ntrue\ntrue\n",
  ],
  [
    "dynamic arithmetic, concatenation, comparison and strict equality",
    `const a: any = 8; const b: any = 2; console.log(a+b); console.log(a-b); console.log(a*b);
     console.log(a/b); console.log(a%b); console.log(a>b); console.log("Lo" + b);
     const nan: any = 0/0; const zero: any = 0; const negative: any = -0;
     const left:any="a"; const right:any="b";
     console.log(nan === nan); console.log(zero === negative); console.log(left !== right);`,
    "10\n6\n16\n4\n0\ntrue\nLo2\nfalse\ntrue\ntrue\n",
  ],
  [
    "dynamic logical operators short circuit and return values",
    `let calls = 0; const hit = () => { calls++; return "hit"; };
     const empty: any = ""; const yes: any = "yes";
     console.log(empty || hit()); console.log(yes || hit()); console.log(empty && hit()); console.log(calls);`,
    "hit\nyes\n\n1\n",
  ],
  [
    "dynamic calls and heterogeneous arrays",
    `const fn: any = (n: number) => n + 1; const values: any[] = [1, "two", true, null, fn];
     console.log(values[0]); console.log(values[1]); console.log(values[4](9)); console.log(Array.isArray(values));`,
    "1\ntwo\n10\ntrue\n",
  ],
] as const) {
  test(`dynamic values: ${name}`, async () => {
    assert.equal((await runNative(source)).stdout, expected);
  });
}

test("dynamic value semantics match Node.js", async () => {
  const source = `const a: any = ""; console.log(a || "fallback"); console.log(typeof a);
    const object: any = {}; console.log(object.missing); object.x = 1; console.log("x" in object);
    delete object.x; console.log("x" in object);`;
  const native = await runNative(source);
  assert.equal(native.stdout, await runWithNode(source));
});
