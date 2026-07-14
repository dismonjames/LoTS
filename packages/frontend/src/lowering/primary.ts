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

export function lowerExpression(
  context: Lowerer,
  node: ts.Expression,
): LoExpression {
  if (ts.isParenthesizedExpression(node))
    return context.lowerExpression(node.expression);
  if (ts.isNumericLiteral(node)) {
    return {
      kind: "number",
      value: Number(node.text),
      type: NUMBER_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return {
      kind: "string",
      value: node.text,
      type: STRING_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  if (
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword
  ) {
    return {
      kind: "boolean",
      value: node.kind === ts.SyntaxKind.TrueKeyword,
      type: BOOLEAN_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  if (node.kind === ts.SyntaxKind.NullKeyword) {
    return {
      kind: "null",
      type: NULL_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  if (node.kind === ts.SyntaxKind.ThisKeyword) {
    context.fail("LOTS1014", "lexical this is not supported", node);
  }
  if (ts.isIdentifier(node)) {
    if (node.text === "undefined") {
      return {
        kind: "undefined",
        type: UNDEFINED_TYPE,
        span: sourceSpan(context.source, node),
      };
    }
    if (node.text === "arguments") {
      context.fail("LOTS1015", "arguments is not supported", node);
    }
    const symbol = context.symbolAt(node);
    const target = context.values.get(symbol);
    if (target) {
      const reference: LoExpression = {
        kind: "reference",
        target: context.targetFor(symbol, target),
        type: target.type,
        span: sourceSpan(context.source, node),
      };
      const narrowed = context.mapType(
        context.checker.getTypeAtLocation(node),
        node,
        false,
      );
      if (isBoxedType(target.type) && !isBoxedType(narrowed)) {
        return {
          kind: "checked-unbox",
          value: reference,
          type: narrowed,
          span: sourceSpan(context.source, node),
        };
      }
      return reference;
    }
    const direct = context.directFunctions.get(symbol);
    if (direct) return context.closureExpression(direct, node);
    context.fail(
      "LOTS2004",
      `identifier is not a supported value: ${node.text}`,
      node,
    );
  }
  if (ts.isArrayLiteralExpression(node)) return context.lowerArrayLiteral(node);
  if (ts.isObjectLiteralExpression(node))
    return context.lowerObjectLiteral(node);
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    const info = context.infoByNode.get(node);
    if (!info) context.internal("closure function was not discovered", node);
    return context.closureExpression(info.fn, node);
  }
  if (ts.isPropertyAccessExpression(node))
    return context.lowerPropertyRead(node);
  if (ts.isElementAccessExpression(node)) {
    const array = context.lowerExpression(node.expression);
    if (isDynamicOperationType(array.type)) {
      if (!node.argumentExpression)
        context.fail("LOTS1023", "dynamic read requires a key", node);
      return {
        kind: "dynamic-property",
        object: array,
        key: context.lowerExpression(node.argumentExpression),
        type: context.mapType(
          context.checker.getTypeAtLocation(node),
          node,
          false,
        ),
        span: sourceSpan(context.source, node),
      };
    }
    context.requireKind(array.type, "array", node.expression, "indexed read");
    if (!node.argumentExpression)
      context.fail("LOTS1023", "array read requires an index", node);
    const index = context.lowerExpression(node.argumentExpression);
    context.requireKind(
      index.type,
      "number",
      node.argumentExpression,
      "array index",
    );
    if (array.type.kind !== "array")
      context.internal("array type narrowing failed", node);
    return {
      kind: "index",
      array,
      index,
      type: array.type.elementType,
      span: sourceSpan(context.source, node),
    };
  }
  if (ts.isPrefixUnaryExpression(node)) {
    if (
      node.operator === ts.SyntaxKind.PlusPlusToken ||
      node.operator === ts.SyntaxKind.MinusMinusToken
    ) {
      return context.lowerUpdate(node.operand, node.operator, true, node);
    }
    const operator = unaryOperator(node.operator, () =>
      context.fail(
        "LOTS1007",
        `unsupported unary operator: ${ts.tokenToString(node.operator) ?? "unknown"}`,
        node,
      ),
    );
    const operand = context.lowerExpression(node.operand);
    if (isDynamicOperationType(operand.type)) {
      return {
        kind: "dynamic-unary",
        operator,
        operand,
        type: operator === "!" ? BOOLEAN_TYPE : { kind: "any" },
        span: sourceSpan(context.source, node),
      };
    }
    context.requireKind(
      operand.type,
      operator === "!" ? "boolean" : "number",
      node.operand,
      "unary expression",
    );
    return {
      kind: "unary",
      operator,
      operand,
      type: operand.type,
      span: sourceSpan(context.source, node),
    };
  }
  if (ts.isTypeOfExpression(node)) {
    return {
      kind: "dynamic-unary",
      operator: "typeof",
      operand: context.lowerExpression(node.expression),
      type: STRING_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  if (ts.isDeleteExpression(node)) {
    const target = node.expression;
    if (ts.isElementAccessExpression(target) && target.argumentExpression) {
      const object = context.lowerExpression(target.expression);
      if (object.type.kind === "array")
        context.fail(
          "LOTS1034",
          "deleting array indexes is not supported",
          node,
        );
      return {
        kind: "dynamic-delete",
        object,
        key: context.lowerExpression(target.argumentExpression),
        type: BOOLEAN_TYPE,
        span: sourceSpan(context.source, node),
      };
    }
    if (ts.isPropertyAccessExpression(target)) {
      return {
        kind: "dynamic-delete",
        object: context.lowerExpression(target.expression),
        key: {
          kind: "string",
          value: target.name.text,
          type: STRING_TYPE,
          span: sourceSpan(context.source, target.name),
        },
        type: BOOLEAN_TYPE,
        span: sourceSpan(context.source, node),
      };
    }
    context.fail("LOTS1034", "delete requires a dynamic object property", node);
  }
  if (ts.isPostfixUnaryExpression(node)) {
    return context.lowerUpdate(node.operand, node.operator, false, node);
  }
  if (ts.isBinaryExpression(node)) return context.lowerBinary(node);
  if (ts.isCallExpression(node)) return context.lowerCall(node);
  if (ts.isNewExpression(node)) return context.lowerNew(node);
  if (ts.isTemplateExpression(node)) {
    context.fail("LOTS1021", "template interpolation is not supported", node);
  }
  return context.fail(
    "LOTS1007",
    `unsupported expression: ${syntaxName(node.kind)}`,
    node,
  );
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
