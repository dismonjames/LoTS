/* eslint-disable @typescript-eslint/no-unused-vars */
import ts from "typescript";
import type { LotsDiagnostic } from "@lots/diagnostics";
import {
  BOOLEAN_TYPE,
  NULL_TYPE,
  NUMBER_TYPE,
  STRING_TYPE,
  UNDEFINED_TYPE,
  VALUE_TYPE,
  VOID_TYPE,
  sameType,
  type LoAccess,
  type LoAssignmentOperator,
  type LoBinaryOperator,
  type LoBlock,
  type LoCapture,
  type LoExpression,
  type LoFunction,
  type LoFunctionType,
  type LoModule,
  type LoObjectType,
  type LoParameter,
  type LoShape,
  type LoStatement,
  type LoTarget,
  type LoType,
  type LoValueSymbol,
  type LoVariable,
} from "@lots/loir";
import { sourceSpan, type FrontendResult } from "../index.js";
import {
  isBoxedType,
  isDynamicOperationType,
  mapIntrinsicDynamicType,
} from "../dynamic/types.js";

type FunctionNode =
  ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;

interface FunctionInfo {
  node: FunctionNode;
  parent?: FunctionInfo;
  fn: LoFunction;
  captureSymbols: ts.Symbol[];
}

class LoweringFailure extends Error {
  constructor(readonly diagnostic: LotsDiagnostic) {
    super(diagnostic.message);
  }
}

import type { Lowerer } from "../lowerer.js";

export function lowerBinary(
  context: Lowerer,
  node: ts.BinaryExpression,
): LoExpression {
  if (isAssignmentToken(node.operatorToken.kind)) {
    context.fail(
      "LOTS1007",
      "assignments are only supported as standalone statements",
      node,
    );
  }
  if (
    node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
    node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken
  ) {
    context.fail(
      "LOTS1030",
      "loose equality is not supported; use === or !==",
      node,
    );
  }
  if (node.operatorToken.kind === ts.SyntaxKind.InKeyword) {
    return {
      kind: "dynamic-in",
      key: context.lowerExpression(node.left),
      object: context.lowerExpression(node.right),
      type: BOOLEAN_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  const operator = binaryOperator(node.operatorToken.kind, node, (message) =>
    context.fail("LOTS1007", message, node),
  );
  const left = context.lowerExpression(node.left);
  const right = context.lowerExpression(node.right);
  const equality = operator === "===" || operator === "!==";
  const ordering =
    operator === "<" ||
    operator === "<=" ||
    operator === ">" ||
    operator === ">=";
  const logical = operator === "&&" || operator === "||";
  if (
    isDynamicOperationType(left.type) ||
    isDynamicOperationType(right.type) ||
    (operator === "+" &&
      (left.type.kind === "string" || right.type.kind === "string") &&
      left.type.kind !== right.type.kind)
  ) {
    return {
      kind: "dynamic-binary",
      operator,
      left,
      right,
      type:
        equality || ordering
          ? BOOLEAN_TYPE
          : operator === "+" &&
              (left.type.kind === "string" || right.type.kind === "string")
            ? STRING_TYPE
            : left.type,
      span: sourceSpan(context.source, node),
    };
  }
  if (logical) {
    context.requireKind(left.type, "boolean", node.left, "logical expression");
    context.requireKind(
      right.type,
      "boolean",
      node.right,
      "logical expression",
    );
  } else if (equality) {
    context.requireCompatible(left.type, right.type, node);
  } else if (
    operator === "+" &&
    left.type.kind === "string" &&
    right.type.kind === "string"
  ) {
    // String concatenation is the only non-numeric arithmetic operation.
  } else {
    context.requireKind(left.type, "number", node.left, "numeric expression");
    context.requireKind(right.type, "number", node.right, "numeric expression");
  }
  const type =
    equality || ordering || logical
      ? BOOLEAN_TYPE
      : left.type.kind === "string"
        ? STRING_TYPE
        : NUMBER_TYPE;
  return {
    kind: "binary",
    operator,
    left,
    right,
    type,
    span: sourceSpan(context.source, node),
  };
}

export function lowerCall(
  context: Lowerer,
  node: ts.CallExpression,
): LoExpression {
  if (context.isConsoleLog(node)) {
    context.fail(
      "LOTS1008",
      "console.log is only supported as a standalone statement",
      node,
    );
  }
  if (
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === "Array" &&
    node.expression.name.text === "isArray"
  ) {
    if (node.arguments.length !== 1 || !node.arguments[0])
      context.fail("LOTS2005", "Array.isArray expects one argument", node);
    return {
      kind: "type-test",
      expected: "array",
      value: context.lowerExpression(node.arguments[0]),
      type: BOOLEAN_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  if (
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === "JSON" &&
    (node.expression.name.text === "parse" ||
      node.expression.name.text === "stringify")
  ) {
    if (node.arguments.length !== 1 || !node.arguments[0])
      context.fail(
        "LOTS1039",
        "JSON operations accept exactly one argument",
        node,
      );
    return {
      kind: "json",
      operation: node.expression.name.text,
      value: context.lowerExpression(node.arguments[0]),
      type:
        node.expression.name.text === "parse"
          ? { kind: "any" }
          : { kind: "union", members: [STRING_TYPE, UNDEFINED_TYPE] },
      span: sourceSpan(context.source, node),
    };
  }
  if (
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "push"
  ) {
    const array = context.lowerExpression(node.expression.expression);
    context.requireKind(
      array.type,
      "array",
      node.expression.expression,
      "array push",
    );
    if (node.arguments.length !== 1)
      context.fail("LOTS1027", "array.push requires one argument", node);
    const argument = node.arguments[0];
    if (!argument || array.type.kind !== "array")
      context.internal("array.push lowering failed", node);
    const value = context.lowerExpression(argument);
    context.requireCompatible(array.type.elementType, value.type, argument);
    return {
      kind: "array-push",
      array,
      value,
      type: NUMBER_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  if (ts.isIdentifier(node.expression)) {
    const symbol = context.symbolAt(node.expression);
    const direct = context.directFunctions.get(symbol);
    if (direct) {
      const args = context.lowerArguments(
        node,
        direct.parameters.map((parameter) => parameter.type),
        direct.name,
      );
      return {
        kind: "call",
        functionId: direct.id,
        cName: direct.cName,
        arguments: args,
        type: direct.returnType,
        span: sourceSpan(context.source, node),
      };
    }
  }
  const callee = context.lowerExpression(node.expression);
  if (isDynamicOperationType(callee.type)) {
    return {
      kind: "dynamic-call",
      callee,
      arguments: node.arguments.map((argument) =>
        context.lowerExpression(argument),
      ),
      type: context.mapType(
        context.checker.getTypeAtLocation(node),
        node,
        true,
      ),
      span: sourceSpan(context.source, node),
    };
  }
  context.requireKind(
    callee.type,
    "function",
    node.expression,
    "indirect call",
  );
  if (callee.type.kind !== "function")
    context.internal("function type narrowing failed", node);
  const args = context.lowerArguments(node, callee.type.parameters, "closure");
  return {
    kind: "indirect-call",
    callee,
    arguments: args,
    type: callee.type.returnType,
    span: sourceSpan(context.source, node),
  };
}

export function lowerArguments(
  context: Lowerer,
  node: ts.CallExpression,
  parameters: LoType[],
  name: string,
): LoExpression[] {
  if (node.arguments.length !== parameters.length) {
    context.fail(
      "LOTS2005",
      `${name} expects ${parameters.length} arguments, got ${node.arguments.length}`,
      node,
    );
  }
  return node.arguments.map((argument, index) => {
    const expected = parameters[index];
    if (!expected) context.internal("call parameter missing", node);
    const value = context.lowerExpression(argument);
    context.requireCompatible(expected, value.type, argument);
    return value;
  });
}

export function lowerNew(
  context: Lowerer,
  node: ts.NewExpression,
): LoExpression {
  if (ts.isIdentifier(node.expression) && node.expression.text === "Error") {
    if (!node.arguments || node.arguments.length !== 1 || !node.arguments[0]) {
      context.fail("LOTS1028", "new Error requires one string argument", node);
    }
    const message = context.lowerExpression(node.arguments[0]);
    context.requireKind(
      message.type,
      "string",
      node.arguments[0],
      "Error message",
    );
    return {
      kind: "new-error",
      message,
      type: VALUE_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  return context.fail(
    "LOTS1020",
    "constructors and classes are not supported",
    node,
  );
}

export function lowerUpdate(
  context: Lowerer,
  operand: ts.Expression,
  token: ts.SyntaxKind,
  prefix: boolean,
  whole: ts.Node,
): LoExpression {
  if (!ts.isIdentifier(operand)) {
    context.fail(
      "LOTS1007",
      "increment and decrement targets must be variables",
      operand,
    );
  }
  const target = context.resolveTarget(operand);
  if ("mutable" in target.symbol && !target.symbol.mutable) {
    context.fail(
      "LOTS2003",
      `cannot update const '${target.symbol.name}'`,
      operand,
    );
  }
  context.requireKind(
    target.symbol.type,
    "number",
    operand,
    "increment or decrement",
  );
  if (
    token !== ts.SyntaxKind.PlusPlusToken &&
    token !== ts.SyntaxKind.MinusMinusToken
  ) {
    context.fail("LOTS1007", "unsupported update operator", whole);
  }
  return {
    kind: "update",
    operator: token === ts.SyntaxKind.PlusPlusToken ? "++" : "--",
    prefix,
    target,
    type: NUMBER_TYPE,
    span: sourceSpan(context.source, whole),
  };
}

export function closureExpression(
  context: Lowerer,
  fn: LoFunction,
  node: ts.Node,
): LoExpression {
  const type: LoFunctionType = {
    kind: "function",
    parameters: fn.parameters.map((parameter) => parameter.type),
    returnType: fn.returnType,
  };
  return {
    kind: "closure",
    functionId: fn.id,
    cName: fn.cName,
    captures: fn.captures,
    type,
    span: sourceSpan(context.source, node),
  };
}

export function targetFor(
  context: Lowerer,
  symbol: ts.Symbol,
  value: LoValueSymbol,
): LoTarget {
  const access: LoAccess =
    context.currentInfo && context.currentInfo.captureSymbols.includes(symbol)
      ? {
          kind: "capture",
          index: context.currentInfo.captureSymbols.indexOf(symbol),
        }
      : { kind: "local" };
  return { symbol: value, access };
}

export function resolveTarget(context: Lowerer, node: ts.Identifier): LoTarget {
  const symbol = context.symbolAt(node);
  const value = context.values.get(symbol);
  if (!value)
    context.fail(
      "LOTS2004",
      `identifier is not a supported variable: ${node.text}`,
      node,
    );
  return context.targetFor(symbol, value);
}

export function functionType(
  context: Lowerer,
  node: FunctionNode,
): LoFunctionType {
  const signature = context.checker.getSignatureFromDeclaration(node);
  if (!signature)
    return context.internal("function type resolution failed", node);
  return {
    kind: "function",
    parameters: node.parameters.map((parameter) =>
      context.mapType(
        context.checker.getTypeAtLocation(parameter),
        parameter,
        false,
      ),
    ),
    returnType: context.mapType(
      context.checker.getReturnTypeOfSignature(signature),
      node,
      true,
    ),
  };
}

function isFunctionNode(node: ts.Node): node is FunctionNode {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node)
  );
}

function functionName(node: FunctionNode, ordinal: number): string {
  if (
    (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) &&
    node.name
  )
    return node.name.text;
  if (
    ts.isVariableDeclaration(node.parent) &&
    ts.isIdentifier(node.parent.name)
  )
    return node.parent.name.text;
  return `anonymous_${ordinal}`;
}

function propertyName(name: ts.PropertyName): string {
  if (
    ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNumericLiteral(name)
  )
    return name.text;
  throw new LoweringFailure({
    code: "LOTS1024",
    message: "computed object properties are not supported",
  });
}

function typeName(type: LoType): string {
  if (type.kind === "array") return `${typeName(type.elementType)}[]`;
  if (type.kind === "object") return type.shapeId;
  if (type.kind === "function") return "function";
  return type.kind;
}

function sanitizeIdentifier(name: string): string {
  const sanitized = name.replace(/[^A-Za-z0-9_]/gu, "_");
  return /^[A-Za-z_]/u.test(sanitized) ? sanitized : `_${sanitized}`;
}

function syntaxName(kind: ts.SyntaxKind): string {
  return ts.SyntaxKind[kind].replace(/([a-z])([A-Z])/gu, "$1 $2").toLowerCase();
}

function isAssignmentToken(kind: ts.SyntaxKind): boolean {
  return (
    kind === ts.SyntaxKind.EqualsToken ||
    kind === ts.SyntaxKind.PlusEqualsToken ||
    kind === ts.SyntaxKind.MinusEqualsToken ||
    kind === ts.SyntaxKind.AsteriskEqualsToken ||
    kind === ts.SyntaxKind.SlashEqualsToken
  );
}

function assignmentOperator(kind: ts.SyntaxKind): LoAssignmentOperator {
  const values = new Map<ts.SyntaxKind, LoAssignmentOperator>([
    [ts.SyntaxKind.EqualsToken, "="],
    [ts.SyntaxKind.PlusEqualsToken, "+="],
    [ts.SyntaxKind.MinusEqualsToken, "-="],
    [ts.SyntaxKind.AsteriskEqualsToken, "*="],
    [ts.SyntaxKind.SlashEqualsToken, "/="],
  ]);
  const value = values.get(kind);
  if (!value) throw new Error(`invalid assignment token ${kind}`);
  return value;
}

function unaryOperator(
  kind: ts.PrefixUnaryOperator,
  unsupported: () => never,
): "!" | "+" | "-" {
  if (kind === ts.SyntaxKind.ExclamationToken) return "!";
  if (kind === ts.SyntaxKind.PlusToken) return "+";
  if (kind === ts.SyntaxKind.MinusToken) return "-";
  return unsupported();
}

function binaryOperator(
  kind: ts.SyntaxKind,
  _node: ts.Node,
  unsupported: (message: string) => never,
): LoBinaryOperator {
  const values = new Map<ts.SyntaxKind, LoBinaryOperator>([
    [ts.SyntaxKind.PlusToken, "+"],
    [ts.SyntaxKind.MinusToken, "-"],
    [ts.SyntaxKind.AsteriskToken, "*"],
    [ts.SyntaxKind.SlashToken, "/"],
    [ts.SyntaxKind.PercentToken, "%"],
    [ts.SyntaxKind.EqualsEqualsEqualsToken, "==="],
    [ts.SyntaxKind.ExclamationEqualsEqualsToken, "!=="],
    [ts.SyntaxKind.LessThanToken, "<"],
    [ts.SyntaxKind.LessThanEqualsToken, "<="],
    [ts.SyntaxKind.GreaterThanToken, ">"],
    [ts.SyntaxKind.GreaterThanEqualsToken, ">="],
    [ts.SyntaxKind.AmpersandAmpersandToken, "&&"],
    [ts.SyntaxKind.BarBarToken, "||"],
  ]);
  const value = values.get(kind);
  if (!value)
    return unsupported(
      `unsupported binary operator: ${ts.tokenToString(kind) ?? syntaxName(kind)}`,
    );
  return value;
}
