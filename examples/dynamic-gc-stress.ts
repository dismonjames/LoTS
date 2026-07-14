let retained: any = null;
for (let i = 0; i < 100; i++) {
  const value: any = { index: i };
  value.label = "temporary" + i;
  value.items = [i, "value", true, null];
  value.call = (input: number) => input + 1;
  value.call(i);
  delete value.label;
  delete value.call;
  retained = JSON.parse(JSON.stringify(value));
}
try {
  const invalid: any = null;
  console.log(invalid.value);
} catch (error) {
  console.log(error.message);
}
console.log(retained.index);
