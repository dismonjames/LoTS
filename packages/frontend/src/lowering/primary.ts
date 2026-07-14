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
import { syntaxName, unaryOperator } from "./syntax.js";

export function lowerExpression(
  context: LoweringContext,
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
  if (ts.isVoidExpression(node)) {
    if (!ts.isNumericLiteral(node.expression))
      context.fail(
        "LOTS1007",
        "void is supported only for side-effect-free numeric operands",
        node,
      );
    return {
      kind: "undefined",
      type: UNDEFINED_TYPE,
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
