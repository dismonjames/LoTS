import ts from "typescript";
import { ANY_TYPE, UNKNOWN_TYPE, type LoType } from "@lots/loir";

export function mapIntrinsicDynamicType(type: ts.Type): LoType | undefined {
  if ((type.flags & ts.TypeFlags.Any) !== 0) return ANY_TYPE;
  if ((type.flags & ts.TypeFlags.Unknown) !== 0) return UNKNOWN_TYPE;
  return undefined;
}

export function isBoxedType(type: LoType): boolean {
  return (
    type.kind === "any" ||
    type.kind === "unknown" ||
    type.kind === "union" ||
    type.kind === "value"
  );
}

export function isDynamicOperationType(type: LoType): boolean {
  return isBoxedType(type);
}
