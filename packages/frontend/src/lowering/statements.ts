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
import { sanitizeIdentifier, syntaxName } from "./syntax.js";

export function lowerBlock(
  context: LoweringContext,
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
  context: LoweringContext,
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
  context: LoweringContext,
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
  context: LoweringContext,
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
