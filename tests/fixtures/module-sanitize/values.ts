export const text = "managed module string";
export const values = [1, 2, 3];
export const object = { active: true };
export const closure = (value: number): number => value + 1;

export function fail(): void {
  throw "module failure";
}
