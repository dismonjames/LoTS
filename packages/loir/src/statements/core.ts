import type { LoNodeBase } from "../metadata/source.js";
import type { LoExpression } from "../expressions/core.js";
import type { LoTarget, LoVariable } from "../declarations/core.js";

export interface LoBlock extends LoNodeBase {
  kind: "block";
  statements: LoStatement[];
}
export type LoStatement =
  | LoVariableDeclaration
  | LoExpressionStatement
  | LoAssignmentStatement
  | LoPropertyAssignment
  | LoIndexAssignment
  | LoIfStatement
  | LoWhileStatement
  | LoForStatement
  | LoReturnStatement
  | LoBlock
  | LoConsoleLog
  | LoThrowStatement
  | LoTryStatement;
export interface LoVariableDeclaration extends LoNodeBase {
  kind: "variable";
  variable: LoVariable;
  initializer: LoExpression;
}
export interface LoExpressionStatement extends LoNodeBase {
  kind: "expression";
  expression: LoExpression;
}
export type LoAssignmentOperator = "=" | "+=" | "-=" | "*=" | "/=";
export interface LoAssignmentStatement extends LoNodeBase {
  kind: "assignment";
  target: LoTarget;
  operator: LoAssignmentOperator;
  value: LoExpression;
}
export interface LoPropertyAssignment extends LoNodeBase {
  kind: "property-assignment";
  object: LoExpression;
  shapeId: string;
  property: string;
  slot: number;
  value: LoExpression;
}
export interface LoIndexAssignment extends LoNodeBase {
  kind: "index-assignment";
  array: LoExpression;
  index: LoExpression;
  value: LoExpression;
}
export interface LoIfStatement extends LoNodeBase {
  kind: "if";
  condition: LoExpression;
  thenBlock: LoBlock;
  elseBlock?: LoBlock;
}
export interface LoWhileStatement extends LoNodeBase {
  kind: "while";
  condition: LoExpression;
  body: LoBlock;
}
export interface LoForStatement extends LoNodeBase {
  kind: "for";
  initializer?: LoStatement;
  condition?: LoExpression;
  incrementor?: LoStatement;
  body: LoBlock;
}
export interface LoReturnStatement extends LoNodeBase {
  kind: "return";
  value?: LoExpression;
}
export interface LoConsoleLog extends LoNodeBase {
  kind: "console-log";
  value: LoExpression;
}
export interface LoThrowStatement extends LoNodeBase {
  kind: "throw";
  value: LoExpression;
}
export interface LoTryStatement extends LoNodeBase {
  kind: "try";
  tryBlock: LoBlock;
  catchVariable?: LoVariable;
  catchBlock?: LoBlock;
  finallyBlock?: LoBlock;
}
