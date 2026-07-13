export type LoType =
  { kind: "number" } | { kind: "boolean" } | { kind: "void" };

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

export interface LoModule extends NodeBase {
  functions: LoFunction[];
  entry: LoBlock;
}

export interface LoFunction extends NodeBase {
  id: string;
  name: string;
  cName: string;
  parameters: LoParameter[];
  returnType: LoType;
  body: LoBlock;
}

export interface LoParameter extends NodeBase {
  id: string;
  name: string;
  cName: string;
  type: LoType;
}

export interface LoVariable extends NodeBase {
  id: string;
  name: string;
  cName: string;
  type: Exclude<LoType, { kind: "void" }>;
  mutable: boolean;
}

export interface LoBlock extends NodeBase {
  kind: "block";
  statements: LoStatement[];
}

export type LoStatement =
  | LoVariableDeclaration
  | LoExpressionStatement
  | LoAssignmentStatement
  | LoIfStatement
  | LoWhileStatement
  | LoForStatement
  | LoReturnStatement
  | LoBlock
  | LoConsoleLog;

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
  target: LoVariable | LoParameter;
  operator: LoAssignmentOperator;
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
  value: LoExpression | { kind: "string"; value: string; span: SourceSpan };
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
  | LoVariableReference
  | LoUnaryExpression
  | LoBinaryExpression
  | LoCallExpression
  | LoUpdateExpression;

export interface LoNumberLiteral extends ExpressionBase {
  kind: "number";
  value: number;
  type: { kind: "number" };
}
export interface LoBooleanLiteral extends ExpressionBase {
  kind: "boolean";
  value: boolean;
  type: { kind: "boolean" };
}
export interface LoVariableReference extends ExpressionBase {
  kind: "reference";
  target: LoVariable | LoParameter;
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
export interface LoUpdateExpression extends ExpressionBase {
  kind: "update";
  operator: "++" | "--";
  prefix: boolean;
  target: LoVariable | LoParameter;
}

export const NUMBER_TYPE = { kind: "number" } as const;
export const BOOLEAN_TYPE = { kind: "boolean" } as const;
export const VOID_TYPE = { kind: "void" } as const;

export function sameType(left: LoType, right: LoType): boolean {
  return left.kind === right.kind;
}
