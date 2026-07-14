import type { SourceSpan } from "../metadata/source.js";
import type { LoType } from "../types/core.js";
import type { LoExpression } from "./core.js";

interface DynamicExpressionBase {
  span: SourceSpan;
  type: LoType;
}

export type LoDynamicUnaryOperator = "!" | "+" | "-" | "typeof";
export type LoDynamicBinaryOperator =
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "<"
  | "<="
  | ">"
  | ">="
  | "==="
  | "!=="
  | "&&"
  | "||";

export interface LoBoxExpression extends DynamicExpressionBase {
  kind: "box";
  value: LoExpression;
}

export interface LoCheckedUnboxExpression extends DynamicExpressionBase {
  kind: "checked-unbox";
  value: LoExpression;
}

export interface LoDynamicUnaryExpression extends DynamicExpressionBase {
  kind: "dynamic-unary";
  operator: LoDynamicUnaryOperator;
  operand: LoExpression;
}

export interface LoDynamicBinaryExpression extends DynamicExpressionBase {
  kind: "dynamic-binary";
  operator: LoDynamicBinaryOperator;
  left: LoExpression;
  right: LoExpression;
}

export interface LoTruthinessExpression extends DynamicExpressionBase {
  kind: "truthiness";
  value: LoExpression;
}

export interface LoDynamicPropertyExpression extends DynamicExpressionBase {
  kind: "dynamic-property";
  object: LoExpression;
  key: LoExpression;
}

export interface LoDynamicSetExpression extends DynamicExpressionBase {
  kind: "dynamic-set";
  object: LoExpression;
  key: LoExpression;
  value: LoExpression;
}

export interface LoDynamicDeleteExpression extends DynamicExpressionBase {
  kind: "dynamic-delete";
  object: LoExpression;
  key: LoExpression;
}

export interface LoDynamicInExpression extends DynamicExpressionBase {
  kind: "dynamic-in";
  key: LoExpression;
  object: LoExpression;
}

export interface LoDynamicCallExpression extends DynamicExpressionBase {
  kind: "dynamic-call";
  callee: LoExpression;
  arguments: LoExpression[];
}

export interface LoTypeTestExpression extends DynamicExpressionBase {
  kind: "type-test";
  value: LoExpression;
  expected: "array";
}

export interface LoJsonExpression extends DynamicExpressionBase {
  kind: "json";
  operation: "parse" | "stringify";
  value: LoExpression;
}
