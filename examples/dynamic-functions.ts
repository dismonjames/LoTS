const increment: any = (value: number) => value + 1;
console.log(increment(10));
const functions: any[] = [increment, (value: number) => value * 2];
console.log(functions[1](8));
