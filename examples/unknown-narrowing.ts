function describe(value: unknown): void {
  if (typeof value === "string") {
    console.log(value.length);
    return;
  }
  if (typeof value === "number") {
    console.log(value + 1);
    return;
  }
  console.log("other");
}

describe("Minh");
describe(41);
describe(true);
