import type { LoAnyType, LoUnionType, LoUnknownType } from "./types/dynamic.js";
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
} from "./expressions/dynamic.js";

export * from "./types/dynamic.js";
export * from "./expressions/dynamic.js";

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

export interface SourceSpan {
  filePath: string;
  start: number;
  length: number;
  line: number;
  column: number;
}
interface NodeBase {
  span: SourceSpan;
}
interface ExpressionBase extends NodeBase {
  type: LoType;
}

export interface LoShapeProperty {
  name: string;
  type: LoType;
  slot: number;
}
export interface LoShape {
  id: string;
  cName: string;
  properties: LoShapeProperty[];
}

export interface LoModule extends NodeBase {
  functions: LoFunction[];
  entry: LoBlock;
  shapes: LoShape[];
}

export interface LoCapture {
  symbolId: string;
  source: LoVariable | LoParameter;
  sourceCaptureIndex?: number;
}

export interface LoFunction extends NodeBase {
  id: string;
  name: string;
  cName: string;
  parameters: LoParameter[];
  returnType: LoType;
  body: LoBlock;
  closure: boolean;
  captures: LoCapture[];
}

export interface LoParameter extends NodeBase {
  id: string;
  name: string;
  cName: string;
  type: LoType;
  captured: boolean;
  ownerId: string;
}

export interface LoVariable extends NodeBase {
  id: string;
  name: string;
  cName: string;
  type: LoType;
  mutable: boolean;
  captured: boolean;
  ownerId: string;
}

export type LoValueSymbol = LoVariable | LoParameter;
export type LoAccess = { kind: "local" } | { kind: "capture"; index: number };
export interface LoTarget {
  symbol: LoValueSymbol;
  access: LoAccess;
}

export interface LoBlock extends NodeBase {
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

export interface LoVariableDeclaration extends NodeBase {
  kind: "variable";
  variable: LoVariable;
  initializer: LoExpression;
}
export interface LoExpressionStatement extends NodeBase {
  kind: "expression";
  expression: LoExpression;
}
export type LoAssignmentOperator = "=" | "+=" | "-=" | "*=" | "/=";
export interface LoAssignmentStatement extends NodeBase {
  kind: "assignment";
  target: LoTarget;
  operator: LoAssignmentOperator;
  value: LoExpression;
}
export interface LoPropertyAssignment extends NodeBase {
  kind: "property-assignment";
  object: LoExpression;
  shapeId: string;
  property: string;
  slot: number;
  value: LoExpression;
}
export interface LoIndexAssignment extends NodeBase {
  kind: "index-assignment";
  array: LoExpression;
  index: LoExpression;
  value: LoExpression;
}
export interface LoIfStatement extends NodeBase {
  kind: "if";
  condition: LoExpression;
  thenBlock: LoBlock;
  elseBlock?: LoBlock;
}
export interface LoWhileStatement extends NodeBase {
  kind: "while";
  condition: LoExpression;
  body: LoBlock;
}
export interface LoForStatement extends NodeBase {
  kind: "for";
  initializer?: LoStatement;
  condition?: LoExpression;
  incrementor?: LoStatement;
  body: LoBlock;
}
export interface LoReturnStatement extends NodeBase {
  kind: "return";
  value?: LoExpression;
}
export interface LoConsoleLog extends NodeBase {
  kind: "console-log";
  value: LoExpression;
}
export interface LoThrowStatement extends NodeBase {
  kind: "throw";
  value: LoExpression;
}
export interface LoTryStatement extends NodeBase {
  kind: "try";
  tryBlock: LoBlock;
  catchVariable?: LoVariable;
  catchBlock?: LoBlock;
  finallyBlock?: LoBlock;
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
  return (
    type.kind === "string" ||
    type.kind === "array" ||
    type.kind === "object" ||
    type.kind === "function" ||
    type.kind === "value" ||
    type.kind === "null" ||
    type.kind === "undefined" ||
    type.kind === "any" ||
    type.kind === "unknown" ||
    type.kind === "union"
  );
}
