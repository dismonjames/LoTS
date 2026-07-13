function fail(): void {
  throw "LoTS failure";
}

try {
  fail();
} catch (error) {
  console.log(error);
} finally {
  console.log("cleanup");
}
