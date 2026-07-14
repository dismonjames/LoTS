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

export function lowerArrayLiteral(
  context: Lowerer,
  node: ts.ArrayLiteralExpression,
): LoExpression {
  if (node.elements.some(ts.isSpreadElement)) {
    context.fail("LOTS1022", "array spread is not supported", node);
  }
  const contextual = context.checker.getContextualType(node);
  const type = context.mapType(
    contextual && (contextual.flags & ts.TypeFlags.Any) === 0
      ? contextual
      : context.checker.getTypeAtLocation(node),
    node,
    false,
  );
  context.requireKind(type, "array", node, "array literal");
  if (type.kind !== "array")
    context.internal("array type narrowing failed", node);
  const elements = node.elements.map((element) => {
    if (ts.isOmittedExpression(element))
      context.fail("LOTS1022", "array holes are not supported", element);
    const value = context.lowerExpression(element);
    context.requireCompatible(type.elementType, value.type, element);
    return value;
  });
  return {
    kind: "array",
    elements,
    type,
    span: sourceSpan(context.source, node),
  };
}

export function lowerObjectLiteral(
  context: Lowerer,
  node: ts.ObjectLiteralExpression,
): LoExpression {
  const type = context.mapType(
    (() => {
      const contextual = context.checker.getContextualType(node);
      return contextual && (contextual.flags & ts.TypeFlags.Any) === 0
        ? contextual
        : context.checker.getTypeAtLocation(node);
    })(),
    node,
    false,
  );
  context.requireKind(type, "object", node, "object literal");
  if (type.kind !== "object")
    context.internal("object type narrowing failed", node);
  const shape = context.shape(type.shapeId, node);
  const properties = node.properties.map((property) => {
    if (ts.isSpreadAssignment(property)) {
      context.fail("LOTS1025", "object spread is not supported", property);
    }
    if (
      ts.isMethodDeclaration(property) ||
      ts.isGetAccessorDeclaration(property) ||
      ts.isSetAccessorDeclaration(property)
    ) {
      context.fail(
        "LOTS1026",
        "object method and accessor syntax is not supported",
        property,
      );
    }
    if (ts.isShorthandPropertyAssignment(property)) {
      const name = property.name.text;
      const metadata = shape.properties.find(
        (candidate) => candidate.name === name,
      );
      if (!metadata)
        context.internal(`shape property '${name}' was not found`, property);
      const symbol =
        context.checker.getShorthandAssignmentValueSymbol(property);
      if (!symbol)
        context.internal(
          "shorthand property value symbol was not resolved",
          property,
        );
      const target = context.values.get(symbol);
      if (!target)
        context.fail(
          "LOTS2004",
          `identifier is not a supported value: ${name}`,
          property.name,
        );
      const value: LoExpression = {
        kind: "reference",
        target: context.targetFor(symbol, target),
        type: target.type,
        span: sourceSpan(context.source, property.name),
      };
      context.requireCompatible(metadata.type, value.type, property.name);
      return { name, slot: metadata.slot, value };
    }
    if (!ts.isPropertyAssignment(property)) {
      return context.fail("LOTS1025", "unsupported object property", property);
    }
    if (property.name && ts.isComputedPropertyName(property.name)) {
      context.fail(
        "LOTS1024",
        "computed object properties are not supported",
        property.name,
      );
    }
    const name = propertyName(property.name);
    const metadata = shape.properties.find(
      (candidate) => candidate.name === name,
    );
    if (!metadata)
      context.internal(`shape property '${name}' was not found`, property);
    const value = context.lowerExpression(property.initializer);
    context.requireCompatible(metadata.type, value.type, property.initializer);
    return { name, slot: metadata.slot, value };
  });
  return {
    kind: "object",
    shapeId: shape.id,
    cShapeName: shape.cName,
    properties,
    type,
    span: sourceSpan(context.source, node),
  };
}

export function lowerPropertyRead(
  context: Lowerer,
  node: ts.PropertyAccessExpression,
): LoExpression {
  const object = context.lowerExpression(node.expression);
  if (
    node.name.text === "length" &&
    (object.type.kind === "string" || object.type.kind === "array")
  ) {
    return {
      kind: "length",
      value: object,
      targetKind: object.type.kind,
      type: NUMBER_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  if (object.type.kind === "value" && node.name.text === "message") {
    return {
      kind: "error-message",
      error: object,
      type: STRING_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  if (isDynamicOperationType(object.type)) {
    return {
      kind: "dynamic-property",
      object,
      key: {
        kind: "string",
        value: node.name.text,
        type: STRING_TYPE,
        span: sourceSpan(context.source, node.name),
      },
      type: context.mapType(
        context.checker.getTypeAtLocation(node),
        node,
        false,
      ),
      span: sourceSpan(context.source, node),
    };
  }
  const property = context.objectProperty(object.type, node.name.text, node);
  return {
    kind: "property",
    object,
    shapeId: object.type.kind === "object" ? object.type.shapeId : "",
    property: property.name,
    slot: property.slot,
    type: property.type,
    span: sourceSpan(context.source, node),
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
