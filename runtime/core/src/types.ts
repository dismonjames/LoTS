export type RuntimeFeature =
  | "core"
  | "string"
  | "array"
  | "object"
  | "closure"
  | "exception"
  | "dynamic"
  | "dynamic-call"
  | "dynamic-object"
  | "type-error"
  | "json";

export const heapKinds = [
  "string",
  "array",
  "object",
  "closure",
  "environment",
  "cell",
  "error",
] as const;

export type HeapKind = (typeof heapKinds)[number];
