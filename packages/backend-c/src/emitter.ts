import type { LoModule, LoType } from "@lots/loir";
import { CModuleEmitter } from "./emit/module-emitter.js";
export { collectRuntimeFeatures } from "./runtime/features.js";
export {
  deterministicShapeSymbol,
  escapeCString,
  sanitizeCIdentifier,
  utf16CodeUnits,
} from "./emit/c-values.js";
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
export interface EmittedExpression {
  lines: string[];
  value: string;
  type: LoType;
}
export function emitC(module: LoModule): string {
  return new CModuleEmitter(module).emit();
}
export { CFunctionEmitter } from "./emit/function-emitter.js";
