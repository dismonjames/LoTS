import type { RuntimeFeature } from "./types.js";

export function runtimeSourceNames(
  features: ReadonlySet<RuntimeFeature>,
): string[] {
  if (features.size === 0) return [];
  const names = new Set(["runtime.c", "gc.c", "string.c", "object.c"]);
  if (features.has("array")) names.add("array.c");
  if (features.has("closure")) names.add("closure.c");
  if (features.has("dynamic")) {
    names.add("dynamic_value.c");
    names.add("dynamic_operator.c");
  }
  if (features.has("dynamic-object")) names.add("dynamic_object.c");
  if (features.has("dynamic-call")) names.add("dynamic_call.c");
  if (features.has("type-error") || features.has("dynamic"))
    names.add("type_error.c");
  if (features.has("json")) {
    names.add("json_parse.c");
    names.add("json_stringify.c");
  }
  if (
    features.has("exception") ||
    features.has("array") ||
    features.has("closure") ||
    features.has("dynamic") ||
    features.has("dynamic-object") ||
    features.has("type-error") ||
    features.has("json")
  ) {
    names.add("exception.c");
  }
  return [...names];
}
