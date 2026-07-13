function makeCounter(start: number): () => number {
  let value = start;

  return () => {
    value++;
    return value;
  };
}

const counter = makeCounter(10);

console.log(counter());
console.log(counter());
console.log(counter());
