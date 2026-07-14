const values: any[] = [1, "two", true, null];
values.push({ active: true });
console.log(values.length);
console.log(values[0]);
console.log(values[1]);
console.log(values[2]);
console.log(values[3]);
console.log(values[4].active);
