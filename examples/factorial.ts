function factorial(n: number): number {
  let result = 1;

  while (n > 1) {
    result *= n;
    n--;
  }

  return result;
}

console.log(factorial(10));
