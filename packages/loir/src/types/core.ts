import type { LoAnyType, LoUnionType, LoUnknownType } from "./dynamic.js";

export interface LoNumberType {
  kind: "number";
}
export interface LoBooleanType {
  kind: "boolean";
}
export interface LoStringType {
  kind: "string";
}
export interface LoVoidType {
  kind: "void";
}
export interface LoNullType {
  kind: "null";
}
export interface LoUndefinedType {
  kind: "undefined";
}
export interface LoNeverType {
  kind: "never";
}
export interface LoValueType {
  kind: "value";
}
export interface LoArrayType {
  kind: "array";
  elementType: LoType;
}
export interface LoObjectType {
  kind: "object";
  shapeId: string;
  nullable?: boolean;
}
export interface LoFunctionType {
  kind: "function";
  parameters: LoType[];
  returnType: LoType;
}

export type LoType =
  | LoNumberType
  | LoBooleanType
  | LoStringType
  | LoVoidType
  | LoNullType
  | LoUndefinedType
  | LoNeverType
  | LoValueType
  | LoArrayType
  | LoObjectType
  | LoFunctionType
  | LoAnyType
  | LoUnknownType
  | LoUnionType<LoType>;

export const NUMBER_TYPE: LoNumberType = { kind: "number" };
export const BOOLEAN_TYPE: LoBooleanType = { kind: "boolean" };
export const STRING_TYPE: LoStringType = { kind: "string" };
export const VOID_TYPE: LoVoidType = { kind: "void" };
export const NULL_TYPE: LoNullType = { kind: "null" };
export const UNDEFINED_TYPE: LoUndefinedType = { kind: "undefined" };
export const VALUE_TYPE: LoValueType = { kind: "value" };

export function sameType(left: LoType, right: LoType): boolean {
  if (left.kind === "any" || right.kind === "any") return true;
  if (left.kind === "unknown") return true;
  if (right.kind === "unknown") return false;
  if (left.kind === "union")
    return left.members.some((member) => sameType(member, right));
  if (right.kind === "union")
    return right.members.some((member) => sameType(left, member));
  if (left.kind === right.kind) {
    if (left.kind === "array" && right.kind === "array")
      return sameType(left.elementType, right.elementType);
    if (left.kind === "object" && right.kind === "object")
      return left.shapeId === right.shapeId;
    if (left.kind === "function" && right.kind === "function") {
      return (
        left.parameters.length === right.parameters.length &&
        left.parameters.every((value, index) => {
          const other = right.parameters[index];
          return other !== undefined && sameType(value, other);
        }) &&
        sameType(left.returnType, right.returnType)
      );
    }
    return true;
  }
  if (left.kind === "null" && right.kind === "object" && right.nullable)
    return true;
  if (right.kind === "null" && left.kind === "object" && left.nullable)
    return true;
  return left.kind === "value" || right.kind === "value";
}

export function isManagedType(type: LoType): boolean {
  return [
    "string",
    "array",
    "object",
    "function",
    "value",
    "null",
    "undefined",
    "any",
    "unknown",
    "union",
  ].includes(type.kind);
}
