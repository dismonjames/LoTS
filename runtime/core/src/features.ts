import type { RuntimeFeature } from "./types.js";

export function runtimeSourceNames(
  features: ReadonlySet<RuntimeFeature>,
): string[] {
  if (features.size === 0) return [];
  const names = new Set(["runtime.c", "gc.c", "string.c", "object.c"]);
  if (features.has("array")) names.add("array.c");
  if (features.has("closure")) names.add("closure.c");
  if (
    features.has("exception") ||
    features.has("array") ||
    features.has("closure")
  ) {
    names.add("exception.c");
  }
  return [...names];
}
