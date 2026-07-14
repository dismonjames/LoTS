import { getB } from "./b.js";
export function getA(): string {
  return "A";
}
export function fromB(): string {
  return getB();
}
