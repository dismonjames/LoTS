import assert from "node:assert/strict";
import test from "node:test";
import { runNative, runWithNode } from "../helpers/native.js";

for (const [name, source, expected] of [
  [
    "computed properties, addition, replacement, missing, delete and in",
    `const object: any = { fixed: 1 }; const key = "added"; object[key] = 2; object[key] = 3;
     console.log(object.fixed); console.log(object[key]); console.log(object.missing);
     console.log(delete object[key]); console.log(delete object[key]);
     console.log(key in object); console.log("fixed" in object);`,
    "1\n3\nundefined\ntrue\ntrue\nfalse\ntrue\n",
  ],
  [
    "dictionary promotion retains deterministic insertion order",
    `const object: any = {}; object.a=1; object.b=2; object.c=3; object.d=4; object.e=5;
     console.log(JSON.stringify(object));`,
    '{"a":1,"b":2,"c":3,"d":4,"e":5}\n',
  ],
  [
    "JSON parse and stringify managed structures",
    `const value: any = JSON.parse("{\\"name\\":\\"Minh\\",\\"scores\\":[10,20],\\"active\\":true}");
     console.log(value.name); console.log(value.scores[1]); console.log(JSON.stringify(value));`,
    'Minh\n20\n{"name":"Minh","scores":[10,20],"active":true}\n',
  ],
  [
    "JSON undefined and nonfinite handling",
    `const object: any = { keep: 1, omit: undefined, values: [undefined, 0/0] };
     console.log(JSON.stringify(object)); console.log(JSON.stringify(undefined));`,
    '{"keep":1,"values":[null,null]}\nundefined\n',
  ],
  [
    "invalid and cyclic JSON errors are catchable",
    `try { JSON.parse("{"); } catch (error) { console.log(error.message); }
     const object: any = {}; object.self = object;
     try { JSON.stringify(object); } catch (error) { console.log(error.message); }`,
    "unexpected end of JSON input\ncyclic value in JSON.stringify\n",
  ],
  [
    "runtime TypeErrors propagate and can be rethrown",
    `function fail(): void { const value: any = 1; value(); }
     try { try { fail(); } catch (error) { throw error; } } catch (error) { console.log(error.message); }
     try { const value: any = null; console.log(value.x); } catch (error) { console.log(error.message); }`,
    "value is not callable\ncannot access property of null\n",
  ],
] as const) {
  test(`dynamic objects/JSON: ${name}`, async () => {
    assert.equal((await runNative(source)).stdout, expected);
  });
}

test("dynamic GC stress preserves live transitions, calls, JSON and errors", async () => {
  const source = `let retained: any = null;
    for (let i=0; i<80; i++) { const object: any = { i }; object.key="value"+i;
      object.values=[i,"x",true,null]; object.fn=(n:number)=>n+1; object.fn(i);
      delete object.fn; retained=JSON.parse(JSON.stringify(object)); }
    try { const bad:any=null; console.log(bad.x); } catch(error) { console.log(error.message); }
    console.log(retained.i);`;
  const result = await runNative(source, {
    ...process.env,
    LOTS_GC_STRESS: "1",
  });
  assert.equal(result.stdout, "cannot access property of null\n79\n");
});

test("supported JSON and dynamic call output matches Node.js", async () => {
  const source = `const value:any=JSON.parse("{\\"name\\":\\"Minh\\",\\"items\\":[1,2]}");
    value.extra=true; delete value.name; const fn:any=(n:number)=>n+1;
    console.log(fn(value.items[1])); console.log(JSON.stringify(value));`;
  assert.equal((await runNative(source)).stdout, await runWithNode(source));
});
