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

export function mapType(
  context: Lowerer,
  type: ts.Type,
  node: ts.Node,
  allowVoid: boolean,
): LoType {
  const cached = context.typeCache.get(type);
  if (cached) return cached;
  const flags = type.flags;
  const dynamic = mapIntrinsicDynamicType(type);
  if (dynamic) return dynamic;
  if ((flags & ts.TypeFlags.NumberLike) !== 0) return NUMBER_TYPE;
  if ((flags & ts.TypeFlags.BooleanLike) !== 0) return BOOLEAN_TYPE;
  if ((flags & ts.TypeFlags.StringLike) !== 0) return STRING_TYPE;
  if ((flags & ts.TypeFlags.Null) !== 0) return NULL_TYPE;
  if ((flags & ts.TypeFlags.Undefined) !== 0) return UNDEFINED_TYPE;
  if ((flags & ts.TypeFlags.Never) !== 0) return { kind: "never" };
  if (allowVoid && (flags & ts.TypeFlags.Void) !== 0) return VOID_TYPE;
  if (type.isUnion()) {
    const result: LoType = {
      kind: "union",
      members: type.types.map((member) =>
        context.mapType(member, node, allowVoid),
      ),
    };
    context.typeCache.set(type, result);
    return result;
  }
  if (context.checker.isArrayType(type)) {
    const element = context.checker.getTypeArguments(
      type as ts.TypeReference,
    )[0];
    if (!element)
      context.fail(
        "LOTS2001",
        "array element type could not be resolved",
        node,
      );
    const result: LoType = {
      kind: "array",
      elementType: context.mapType(element, node, false),
    };
    context.typeCache.set(type, result);
    return result;
  }
  const signatures = type.getCallSignatures();
  if (signatures.length > 0) {
    if (signatures.length !== 1)
      context.fail("LOTS1010", "function overloads are not supported", node);
    const signature = signatures[0];
    if (!signature) context.internal("call signature missing", node);
    const parameters = signature.getParameters().map((parameter) => {
      const declaration =
        parameter.valueDeclaration ?? parameter.declarations?.[0] ?? node;
      return context.mapType(
        context.checker.getTypeOfSymbolAtLocation(parameter, declaration),
        declaration,
        false,
      );
    });
    const result: LoFunctionType = {
      kind: "function",
      parameters,
      returnType: context.mapType(
        context.checker.getReturnTypeOfSignature(signature),
        node,
        true,
      ),
    };
    context.typeCache.set(type, result);
    return result;
  }
  if ((flags & ts.TypeFlags.Object) !== 0)
    return context.mapObjectType(type, node);
  return context.fail(
    "LOTS2001",
    `unsupported type: ${context.checker.typeToString(type)}`,
    node,
  );
}

export function mapObjectType(
  context: Lowerer,
  type: ts.Type,
  node: ts.Node,
): LoObjectType {
  const properties = context.checker.getPropertiesOfType(type);
  const key = properties
    .map((property) => {
      const declaration =
        property.valueDeclaration ?? property.declarations?.[0] ?? node;
      return `${property.getName()}:${context.checker.typeToString(context.checker.getTypeOfSymbolAtLocation(property, declaration))}`;
    })
    .join(";");
  const existing = context.shapesByKey.get(key);
  if (existing) {
    context.typeCache.set(type, existing);
    return existing;
  }
  const ordinal = context.nextShapeId++;
  const result: LoObjectType = {
    kind: "object",
    shapeId: `shape_${ordinal}`,
  };
  context.typeCache.set(type, result);
  context.shapesByKey.set(key, result);
  const shape: LoShape = {
    id: result.shapeId,
    cName: `lots_shape_${ordinal}`,
    properties: [],
  };
  context.shapes.push(shape);
  shape.properties = properties.map((property, slot) => {
    const declaration =
      property.valueDeclaration ?? property.declarations?.[0] ?? node;
    return {
      name: property.getName(),
      type: context.mapType(
        context.checker.getTypeOfSymbolAtLocation(property, declaration),
        declaration,
        false,
      ),
      slot,
    };
  });
  return result;
}

export function shape(context: Lowerer, id: string, node: ts.Node): LoShape {
  const result = context.shapes.find((shape) => shape.id === id);
  if (!result)
    return context.fail("LOTS2006", `invalid runtime shape: ${id}`, node);
  return result;
}

export function objectProperty(
  context: Lowerer,
  type: LoType,
  name: string,
  node: ts.Node,
) {
  if (type.kind !== "object") {
    if (type.kind === "array")
      context.fail("LOTS1027", `unsupported array property: ${name}`, node);
    context.fail("LOTS1023", "dynamic property access is not supported", node);
  }
  const property = context
    .shape(type.shapeId, node)
    .properties.find((candidate) => candidate.name === name);
  if (!property)
    return context.fail(
      "LOTS2006",
      `property '${name}' is not present in the fixed object shape`,
      node,
    );
  return property;
}

export function requireKind(
  context: Lowerer,
  type: LoType,
  kind: LoType["kind"],
  node: ts.Node,
  description: string,
): void {
  if (type.kind !== kind)
    context.fail(
      "LOTS2001",
      `${description} requires ${kind}, got ${type.kind}`,
      node,
    );
}

export function requireCompatible(
  context: Lowerer,
  expected: LoType,
  actual: LoType,
  node: ts.Node,
): void {
  if (!sameType(expected, actual)) {
    context.fail(
      "LOTS2001",
      `type mismatch: expected ${typeName(expected)}, got ${typeName(actual)}`,
      node,
    );
  }
}

export function isConsoleLog(
  context: Lowerer,
  node: ts.CallExpression,
): boolean {
  return (
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === "console" &&
    node.expression.name.text === "log"
  );
}

export function symbolAt(context: Lowerer, node: ts.Node): ts.Symbol {
  const symbol = context.checker.getSymbolAtLocation(node);
  if (!symbol)
    return context.internal("TypeScript symbol resolution failed", node);
  return symbol;
}

export function fail(
  context: Lowerer,
  code: LotsDiagnostic["code"],
  message: string,
  node: ts.Node,
): never {
  const span = sourceSpan(context.source, node);
  const excerpt = context.source.text.split(/\r?\n/u)[span.line - 1] ?? "";
  throw new LoweringFailure({
    code,
    message,
    location: {
      filePath: span.filePath,
      line: span.line,
      column: span.column,
      length: Math.max(
        1,
        Math.min(span.length, Math.max(1, excerpt.length - span.column + 2)),
      ),
      excerpt,
    },
  });
}

export function internal(
  context: Lowerer,
  message: string,
  node: ts.Node,
): never {
  return context.fail("LOTS9002", message, node);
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
