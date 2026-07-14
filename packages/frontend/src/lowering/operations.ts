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
import { sourceSpan } from "../adapter/source-span.js";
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

import type { LoweringContext } from "./context.js";
import { binaryOperator, isAssignmentToken } from "./syntax.js";

export function lowerBinary(
  context: LoweringContext,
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
  const operator = binaryOperator(node.operatorToken.kind, (message) =>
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

export function lowerUpdate(
  context: LoweringContext,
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
  context: LoweringContext,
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
  context: LoweringContext,
  symbol: ts.Symbol,
  value: LoValueSymbol,
): LoTarget {
  const access: LoAccess =
    context.currentInfo?.fn.closure &&
    context.currentInfo.captureSymbols.includes(symbol)
      ? {
          kind: "capture",
          index: context.currentInfo.captureSymbols.indexOf(symbol),
        }
      : { kind: "local" };
  return { symbol: value, access };
}

export function resolveTarget(
  context: LoweringContext,
  node: ts.Identifier,
): LoTarget {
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
  context: LoweringContext,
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
