export type RuntimeFeature =
  "core" | "string" | "array" | "object" | "closure" | "exception";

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
