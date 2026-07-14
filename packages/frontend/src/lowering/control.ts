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
import { isFunctionNode } from "../analysis/functions.js";
import { sanitizeIdentifier, syntaxName } from "./syntax.js";

export function lowerFor(
  context: LoweringContext,
  node: ts.ForStatement,
  topLevel: boolean,
): LoStatement {
  let initializer: LoStatement | undefined;
  let condition: LoExpression | undefined;
  let incrementor: LoStatement | undefined;
  if (node.initializer) {
    if (ts.isVariableDeclarationList(node.initializer)) {
      if (node.initializer.declarations.length !== 1) {
        context.fail(
          "LOTS1007",
          "for loops support one initializer declaration",
          node.initializer,
        );
      }
      const fake = ts.factory.createVariableStatement(
        undefined,
        node.initializer,
      );
      ts.setTextRange(fake, node.initializer);
      initializer = context.lowerVariables(fake)[0];
    } else {
      const fake = ts.factory.createExpressionStatement(node.initializer);
      ts.setTextRange(fake, node.initializer);
      initializer = context.lowerExpressionStatement(fake);
    }
  }
  if (node.condition) {
    condition = context.lowerCondition(node.condition);
  }
  if (node.incrementor) {
    const fake = ts.factory.createExpressionStatement(node.incrementor);
    ts.setTextRange(fake, node.incrementor);
    incrementor = context.lowerExpressionStatement(fake);
  }
  return {
    kind: "for",
    ...(initializer ? { initializer } : {}),
    ...(condition ? { condition } : {}),
    ...(incrementor ? { incrementor } : {}),
    body: context.asBlock(node.statement, topLevel),
    span: sourceSpan(context.source, node),
  };
}

export function lowerTry(
  context: LoweringContext,
  node: ts.TryStatement,
  topLevel: boolean,
): LoStatement {
  if (node.finallyBlock) context.validateFinallyRegion(node);
  const result: Extract<LoStatement, { kind: "try" }> = {
    kind: "try",
    tryBlock: context.lowerBlock(node.tryBlock, topLevel),
    span: sourceSpan(context.source, node),
  };
  if (node.catchClause) {
    if (
      !node.catchClause.variableDeclaration ||
      !ts.isIdentifier(node.catchClause.variableDeclaration.name)
    ) {
      context.fail(
        "LOTS1019",
        "catch requires an identifier binding",
        node.catchClause,
      );
    }
    const name = node.catchClause.variableDeclaration.name;
    const symbol = context.symbolAt(name);
    const ordinal = context.nextValueId++;
    const variable: LoVariable = {
      id: `local_${ordinal}`,
      name: name.text,
      cName: `lots_local_${sanitizeIdentifier(name.text)}_${ordinal}`,
      type: VALUE_TYPE,
      mutable: true,
      captured: context.capturedSymbols.has(symbol),
      ownerId: context.currentInfo?.fn.id ?? "entry",
      span: sourceSpan(context.source, name),
    };
    context.values.set(symbol, variable);
    result.catchVariable = variable;
    result.catchBlock = context.lowerBlock(node.catchClause.block, topLevel);
  }
  if (node.finallyBlock)
    result.finallyBlock = context.lowerBlock(node.finallyBlock, topLevel);
  return result;
}

export function validateFinallyRegion(
  context: LoweringContext,
  node: ts.TryStatement,
): void {
  const inspect = (child: ts.Node): void => {
    if (child !== node && isFunctionNode(child)) return;
    if (
      ts.isReturnStatement(child) ||
      ts.isBreakStatement(child) ||
      ts.isContinueStatement(child)
    ) {
      context.fail(
        "LOTS1016",
        `${syntaxName(child.kind)} crossing a finally region is not supported`,
        child,
      );
    }
    ts.forEachChild(child, inspect);
  };
  inspect(node);
}

export function asBlock(
  context: LoweringContext,
  node: ts.Statement,
  topLevel: boolean,
): LoBlock {
  if (ts.isBlock(node)) return context.lowerBlock(node, topLevel);
  return {
    kind: "block",
    statements: context.lowerStatement(node, topLevel),
    span: sourceSpan(context.source, node),
  };
}

export function lowerConsoleLog(
  context: LoweringContext,
  node: ts.CallExpression,
): LoStatement {
  if (node.arguments.length !== 1) {
    context.fail("LOTS1008", "console.log requires exactly one argument", node);
  }
  const argument = node.arguments[0];
  if (!argument) context.internal("console.log argument missing", node);
  return {
    kind: "console-log",
    value: context.lowerExpression(argument),
    span: sourceSpan(context.source, node),
  };
}

export function lowerCondition(
  context: LoweringContext,
  node: ts.Expression,
): LoExpression {
  const value = context.lowerExpression(node);
  if (value.type.kind === "boolean") return value;
  if (isDynamicOperationType(value.type)) {
    return {
      kind: "truthiness",
      value,
      type: BOOLEAN_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  context.requireKind(value.type, "boolean", node, "condition");
  return value;
}
