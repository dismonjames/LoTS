import type { LoType, SourceSpan } from "../index.js";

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
  value: import("../index.js").LoExpression;
}

export interface LoCheckedUnboxExpression extends DynamicExpressionBase {
  kind: "checked-unbox";
  value: import("../index.js").LoExpression;
}

export interface LoDynamicUnaryExpression extends DynamicExpressionBase {
  kind: "dynamic-unary";
  operator: LoDynamicUnaryOperator;
  operand: import("../index.js").LoExpression;
}

export interface LoDynamicBinaryExpression extends DynamicExpressionBase {
  kind: "dynamic-binary";
  operator: LoDynamicBinaryOperator;
  left: import("../index.js").LoExpression;
  right: import("../index.js").LoExpression;
}

export interface LoTruthinessExpression extends DynamicExpressionBase {
  kind: "truthiness";
  value: import("../index.js").LoExpression;
}

export interface LoDynamicPropertyExpression extends DynamicExpressionBase {
  kind: "dynamic-property";
  object: import("../index.js").LoExpression;
  key: import("../index.js").LoExpression;
}

export interface LoDynamicSetExpression extends DynamicExpressionBase {
  kind: "dynamic-set";
  object: import("../index.js").LoExpression;
  key: import("../index.js").LoExpression;
  value: import("../index.js").LoExpression;
}

export interface LoDynamicDeleteExpression extends DynamicExpressionBase {
  kind: "dynamic-delete";
  object: import("../index.js").LoExpression;
  key: import("../index.js").LoExpression;
}

export interface LoDynamicInExpression extends DynamicExpressionBase {
  kind: "dynamic-in";
  key: import("../index.js").LoExpression;
  object: import("../index.js").LoExpression;
}

export interface LoDynamicCallExpression extends DynamicExpressionBase {
  kind: "dynamic-call";
  callee: import("../index.js").LoExpression;
  arguments: import("../index.js").LoExpression[];
}

export interface LoTypeTestExpression extends DynamicExpressionBase {
  kind: "type-test";
  value: import("../index.js").LoExpression;
  expected: "array";
}

export interface LoJsonExpression extends DynamicExpressionBase {
  kind: "json";
  operation: "parse" | "stringify";
  value: import("../index.js").LoExpression;
}
