import type { LoNodeBase } from "../metadata/source.js";
import type {
  LoArrayType,
  LoBooleanType,
  LoFunctionType,
  LoNullType,
  LoNumberType,
  LoObjectType,
  LoStringType,
  LoType,
  LoUndefinedType,
  LoValueType,
} from "../types/core.js";
import type { LoCapture, LoTarget } from "../declarations/core.js";
import type {
  LoBoxExpression,
  LoCheckedUnboxExpression,
  LoDynamicBinaryExpression,
  LoDynamicCallExpression,
  LoDynamicDeleteExpression,
  LoDynamicInExpression,
  LoDynamicPropertyExpression,
  LoDynamicSetExpression,
  LoDynamicUnaryExpression,
  LoJsonExpression,
  LoTruthinessExpression,
  LoTypeTestExpression,
} from "./dynamic.js";

interface ExpressionBase extends LoNodeBase {
  type: LoType;
}
export type LoUnaryOperator = "!" | "+" | "-";
export type LoBinaryOperator =
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "==="
  | "!=="
  | "<"
  | "<="
  | ">"
  | ">="
  | "&&"
  | "||";
export type LoExpression =
  | LoNumberLiteral
  | LoBooleanLiteral
  | LoStringLiteral
  | LoNullLiteral
  | LoUndefinedLiteral
  | LoVariableReference
  | LoUnaryExpression
  | LoBinaryExpression
  | LoCallExpression
  | LoIndirectCallExpression
  | LoUpdateExpression
  | LoArrayLiteral
  | LoObjectLiteral
  | LoPropertyRead
  | LoIndexRead
  | LoLengthExpression
  | LoArrayPush
  | LoClosureExpression
  | LoNewErrorExpression
  | LoErrorMessageExpression
  | LoBoxExpression
  | LoCheckedUnboxExpression
  | LoDynamicUnaryExpression
  | LoDynamicBinaryExpression
  | LoTruthinessExpression
  | LoDynamicPropertyExpression
  | LoDynamicSetExpression
  | LoDynamicDeleteExpression
  | LoDynamicInExpression
  | LoDynamicCallExpression
  | LoTypeTestExpression
  | LoJsonExpression;

export interface LoNumberLiteral extends ExpressionBase {
  kind: "number";
  value: number;
  type: LoNumberType;
}
export interface LoBooleanLiteral extends ExpressionBase {
  kind: "boolean";
  value: boolean;
  type: LoBooleanType;
}
export interface LoStringLiteral extends ExpressionBase {
  kind: "string";
  value: string;
  type: LoStringType;
}
export interface LoNullLiteral extends ExpressionBase {
  kind: "null";
  type: LoNullType;
}
export interface LoUndefinedLiteral extends ExpressionBase {
  kind: "undefined";
  type: LoUndefinedType;
}
export interface LoVariableReference extends ExpressionBase {
  kind: "reference";
  target: LoTarget;
}
export interface LoUnaryExpression extends ExpressionBase {
  kind: "unary";
  operator: LoUnaryOperator;
  operand: LoExpression;
}
export interface LoBinaryExpression extends ExpressionBase {
  kind: "binary";
  operator: LoBinaryOperator;
  left: LoExpression;
  right: LoExpression;
}
export interface LoCallExpression extends ExpressionBase {
  kind: "call";
  functionId: string;
  cName: string;
  arguments: LoExpression[];
}
export interface LoIndirectCallExpression extends ExpressionBase {
  kind: "indirect-call";
  callee: LoExpression;
  arguments: LoExpression[];
}
export interface LoUpdateExpression extends ExpressionBase {
  kind: "update";
  operator: "++" | "--";
  prefix: boolean;
  target: LoTarget;
}
export interface LoArrayLiteral extends ExpressionBase {
  kind: "array";
  elements: LoExpression[];
  type: LoArrayType;
}
export interface LoObjectPropertyValue {
  name: string;
  slot: number;
  value: LoExpression;
}
export interface LoObjectLiteral extends ExpressionBase {
  kind: "object";
  shapeId: string;
  cShapeName: string;
  properties: LoObjectPropertyValue[];
  type: LoObjectType;
}
export interface LoPropertyRead extends ExpressionBase {
  kind: "property";
  object: LoExpression;
  shapeId: string;
  property: string;
  slot: number;
}
export interface LoIndexRead extends ExpressionBase {
  kind: "index";
  array: LoExpression;
  index: LoExpression;
}
export interface LoLengthExpression extends ExpressionBase {
  kind: "length";
  value: LoExpression;
  targetKind: "string" | "array";
  type: LoNumberType;
}
export interface LoArrayPush extends ExpressionBase {
  kind: "array-push";
  array: LoExpression;
  value: LoExpression;
  type: LoNumberType;
}
export interface LoClosureExpression extends ExpressionBase {
  kind: "closure";
  functionId: string;
  cName: string;
  captures: LoCapture[];
  type: LoFunctionType;
}
export interface LoNewErrorExpression extends ExpressionBase {
  kind: "new-error";
  message: LoExpression;
  type: LoValueType;
}
export interface LoErrorMessageExpression extends ExpressionBase {
  kind: "error-message";
  error: LoExpression;
  type: LoStringType;
}
