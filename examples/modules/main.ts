import format from "./formatting.js";
import { add } from "./math.js";
import { count, increment } from "./counter.js";
console.log(format(add(10, 20)));
console.log(count);
increment();
console.log(count);
