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

export function lowerBlock(
  context: Lowerer,
  node: ts.Block,
  topLevel: boolean,
): LoBlock {
  const statements: LoStatement[] = [];
  for (const statement of node.statements) {
    statements.push(...context.lowerStatement(statement, topLevel));
  }
  return { kind: "block", statements, span: sourceSpan(context.source, node) };
}

export function lowerStatement(
  context: Lowerer,
  node: ts.Statement,
  topLevel: boolean,
): LoStatement[] {
  if (ts.isVariableStatement(node)) return context.lowerVariables(node);
  if (ts.isFunctionDeclaration(node))
    return [context.lowerNestedDeclaration(node)];
  if (ts.isExpressionStatement(node))
    return [context.lowerExpressionStatement(node)];
  if (ts.isBlock(node)) return [context.lowerBlock(node, topLevel)];
  if (ts.isIfStatement(node)) {
    const condition = context.lowerCondition(node.expression);
    const result: Extract<LoStatement, { kind: "if" }> = {
      kind: "if",
      condition,
      thenBlock: context.asBlock(node.thenStatement, topLevel),
      span: sourceSpan(context.source, node),
    };
    if (node.elseStatement)
      result.elseBlock = context.asBlock(node.elseStatement, topLevel);
    return [result];
  }
  if (ts.isWhileStatement(node)) {
    const condition = context.lowerCondition(node.expression);
    return [
      {
        kind: "while",
        condition,
        body: context.asBlock(node.statement, topLevel),
        span: sourceSpan(context.source, node),
      },
    ];
  }
  if (ts.isForStatement(node)) return [context.lowerFor(node, topLevel)];
  if (ts.isReturnStatement(node)) {
    if (topLevel)
      context.fail("LOTS1007", "top-level return is not supported", node);
    const result: Extract<LoStatement, { kind: "return" }> = {
      kind: "return",
      span: sourceSpan(context.source, node),
    };
    if (node.expression)
      result.value = context.lowerExpression(node.expression);
    return [result];
  }
  if (ts.isThrowStatement(node)) {
    if (!node.expression)
      context.fail("LOTS1018", "throw requires a value", node);
    return [
      {
        kind: "throw",
        value: context.lowerExpression(node.expression),
        span: sourceSpan(context.source, node),
      },
    ];
  }
  if (ts.isTryStatement(node)) return [context.lowerTry(node, topLevel)];
  if (ts.isClassDeclaration(node)) {
    context.fail("LOTS1020", "classes are not supported in Milestone 1", node);
  }
  if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
    return [];
  if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) {
    context.fail("LOTS1007", `${syntaxName(node.kind)} is not supported`, node);
  }
  return context.fail(
    "LOTS1007",
    `unsupported syntax: ${syntaxName(node.kind)}`,
    node,
  );
}

export function lowerNestedDeclaration(
  context: Lowerer,
  node: ts.FunctionDeclaration,
): LoStatement {
  if (!node.name) return context.internal("nested function has no name", node);
  const record = context.nestedDeclarations.get(context.symbolAt(node.name));
  if (!record)
    context.fail(
      "LOTS1011",
      "nested function declaration was not registered",
      node,
    );
  return {
    kind: "variable",
    variable: record.variable,
    initializer: context.closureExpression(record.fn, node),
    span: sourceSpan(context.source, node),
  };
}

export function lowerVariables(
  context: Lowerer,
  node: ts.VariableStatement,
): LoStatement[] {
  if (
    (node.declarationList.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) ===
    0
  ) {
    context.fail("LOTS1007", "var is not supported; use let or const", node);
  }
  const mutable = (node.declarationList.flags & ts.NodeFlags.Const) === 0;
  return node.declarationList.declarations.map((declaration) => {
    if (!ts.isIdentifier(declaration.name)) {
      context.fail(
        "LOTS1007",
        "destructuring declarations are not supported",
        declaration.name,
      );
    }
    if (!declaration.initializer) {
      context.fail("LOTS2002", "variables require an initializer", declaration);
    }
    const symbol = context.symbolAt(declaration.name);
    const type = context.mapType(
      context.checker.getTypeAtLocation(declaration),
      declaration,
      false,
    );
    const initializer = context.lowerExpression(declaration.initializer);
    context.requireCompatible(type, initializer.type, declaration.initializer);
    const ordinal = context.nextValueId++;
    const variable: LoVariable = {
      id: `local_${ordinal}`,
      name: declaration.name.text,
      cName: `lots_local_${sanitizeIdentifier(declaration.name.text)}_${ordinal}`,
      type,
      mutable,
      captured: context.capturedSymbols.has(symbol),
      ownerId: context.currentInfo?.fn.id ?? "entry",
      span: sourceSpan(context.source, declaration),
    };
    context.values.set(symbol, variable);
    return {
      kind: "variable",
      variable,
      initializer,
      span: sourceSpan(context.source, declaration),
    };
  });
}

export function lowerExpressionStatement(
  context: Lowerer,
  node: ts.ExpressionStatement,
): LoStatement {
  const expression = node.expression;
  if (ts.isCallExpression(expression) && context.isConsoleLog(expression)) {
    return context.lowerConsoleLog(expression);
  }
  if (
    ts.isBinaryExpression(expression) &&
    isAssignmentToken(expression.operatorToken.kind)
  ) {
    const value = context.lowerExpression(expression.right);
    if (ts.isIdentifier(expression.left)) {
      const target = context.resolveTarget(expression.left);
      if ("mutable" in target.symbol && !target.symbol.mutable) {
        context.fail(
          "LOTS2003",
          `cannot assign to const '${target.symbol.name}'`,
          expression.left,
        );
      }
      context.requireCompatible(
        target.symbol.type,
        value.type,
        expression.right,
      );
      if (expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken) {
        context.requireKind(
          target.symbol.type,
          "number",
          expression.left,
          "compound assignment",
        );
      }
      return {
        kind: "assignment",
        target,
        operator: assignmentOperator(expression.operatorToken.kind),
        value,
        span: sourceSpan(context.source, node),
      };
    }
    if (expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken) {
      context.fail(
        "LOTS1007",
        "compound assignment is only supported for variables",
        expression.left,
      );
    }
    if (ts.isPropertyAccessExpression(expression.left)) {
      const object = context.lowerExpression(expression.left.expression);
      if (isDynamicOperationType(object.type)) {
        return {
          kind: "expression",
          expression: {
            kind: "dynamic-set",
            object,
            key: {
              kind: "string",
              value: expression.left.name.text,
              type: STRING_TYPE,
              span: sourceSpan(context.source, expression.left.name),
            },
            value,
            type: value.type,
            span: sourceSpan(context.source, expression),
          },
          span: sourceSpan(context.source, node),
        };
      }
      const property = context.objectProperty(
        object.type,
        expression.left.name.text,
        expression.left,
      );
      context.requireCompatible(property.type, value.type, expression.right);
      return {
        kind: "property-assignment",
        object,
        shapeId: object.type.kind === "object" ? object.type.shapeId : "",
        property: property.name,
        slot: property.slot,
        value,
        span: sourceSpan(context.source, node),
      };
    }
    if (ts.isElementAccessExpression(expression.left)) {
      const array = context.lowerExpression(expression.left.expression);
      if (!expression.left.argumentExpression) {
        context.fail(
          "LOTS1023",
          "array assignment requires an index",
          expression.left,
        );
      }
      if (isDynamicOperationType(array.type)) {
        return {
          kind: "expression",
          expression: {
            kind: "dynamic-set",
            object: array,
            key: context.lowerExpression(expression.left.argumentExpression),
            value,
            type: value.type,
            span: sourceSpan(context.source, expression),
          },
          span: sourceSpan(context.source, node),
        };
      }
      context.requireKind(
        array.type,
        "array",
        expression.left.expression,
        "indexed assignment",
      );
      const index = context.lowerExpression(expression.left.argumentExpression);
      context.requireKind(
        index.type,
        "number",
        expression.left.argumentExpression,
        "array index",
      );
      if (array.type.kind === "array")
        context.requireCompatible(
          array.type.elementType,
          value.type,
          expression.right,
        );
      return {
        kind: "index-assignment",
        array,
        index,
        value,
        span: sourceSpan(context.source, node),
      };
    }
    context.fail("LOTS1023", "unsupported assignment target", expression.left);
  }
  return {
    kind: "expression",
    expression: context.lowerExpression(expression),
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
