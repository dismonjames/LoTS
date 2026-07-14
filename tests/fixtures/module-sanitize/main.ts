import * as managed from "./barrel.js";

console.log(managed.text);
console.log(managed.values[1]);
console.log(managed.object.active);
console.log(managed.closure(10));

try {
  managed.fail();
} catch (error) {
  console.log(error);
}
