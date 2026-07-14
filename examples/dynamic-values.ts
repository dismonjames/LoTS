function add(a: any, b: any): any {
  return a + b;
}

console.log(add(10, 20));
console.log(add("Lo", "TS"));
const empty: any = "";
console.log(empty || "fallback");
console.log(typeof add);
console.log(null);
console.log(undefined);
