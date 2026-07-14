import ts from "typescript";
import {
  VOID_TYPE,
  type LoCapture,
  type LoParameter,
  type LoVariable,
} from "@lots/loir";
import { sourceSpan } from "../adapter/source-span.js";
import type { LoweringContext } from "../lowering/context.js";
import type { FunctionInfo, FunctionNode } from "../lowering/model.js";

export function hasTopLevelClosureRoot(info: FunctionInfo): boolean {
  let root = info;
  while (root.parent) root = root.parent;
  return root.fn.closure || root.captureSymbols.length > 0;
}

export function rejectModuleBoundary(context: LoweringContext): void {
  for (const statement of context.source.statements) {
    if (
      ts.isImportDeclaration(statement) ||
      ts.isImportEqualsDeclaration(statement) ||
      ts.isExportDeclaration(statement) ||
      ts.isExportAssignment(statement) ||
      (ts.canHaveModifiers(statement) &&
        ts
          .getModifiers(statement)
          ?.some(
            (modifier) =>
              modifier.kind === ts.SyntaxKind.ExportKeyword ||
              modifier.kind === ts.SyntaxKind.DefaultKeyword,
          ))
    ) {
      context.fail(
        "LOTS1002",
        "imports and exports are not supported in single-file lowering",
        statement,
      );
    }
  }
}

export function discoverProgram(context: LoweringContext): void {
  const visit = (node: ts.Node, parent: FunctionInfo | undefined): void => {
    let owner = parent;
    if (isFunctionNode(node)) {
      validateFunction(context, node);
      const ordinal = context.nextFunctionId++;
      const topLevel =
        ts.isFunctionDeclaration(node) && node.parent === context.source;
      const name = functionName(node, ordinal);
      const info: FunctionInfo = {
        node,
        ...(parent ? { parent } : {}),
        fn: {
          id: `fn_${ordinal}`,
          name,
          cName: `${topLevel ? "lots_fn" : "lots_closure"}_${sanitizeIdentifier(name)}_${ordinal}`,
          parameters: [],
          returnType: VOID_TYPE,
          body: {
            kind: "block",
            statements: [],
            span: sourceSpan(context.source, node.body ?? node),
          },
          closure: !topLevel,
          captures: [],
          span: sourceSpan(context.source, node),
        },
        captureSymbols: [],
      };
      context.infos.push(info);
      context.infoByNode.set(node, info);
      owner = info;
      for (const parameter of node.parameters) {
        if (!ts.isIdentifier(parameter.name))
          context.fail(
            "LOTS1007",
            "destructured parameters are not supported",
            parameter.name,
          );
        context.ownerBySymbol.set(context.symbolAt(parameter.name), info);
      }
      if (ts.isFunctionDeclaration(node) && node.name) {
        const symbol = context.symbolAt(node.name);
        if (topLevel) context.directFunctions.set(symbol, info.fn);
        else context.ownerBySymbol.set(symbol, parent ?? "entry");
      }
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name))
      context.ownerBySymbol.set(context.symbolAt(node.name), owner ?? "entry");
    if (
      ts.isCatchClause(node) &&
      node.variableDeclaration &&
      ts.isIdentifier(node.variableDeclaration.name)
    )
      context.ownerBySymbol.set(
        context.symbolAt(node.variableDeclaration.name),
        owner ?? "entry",
      );
    ts.forEachChild(node, (child) => visit(child, owner));
  };
  ts.forEachChild(context.source, (node) => visit(node, undefined));
}

export function analyzeCaptures(context: LoweringContext): void {
  for (const info of context.infos) {
    const visit = (node: ts.Node): void => {
      if (node !== info.node && isFunctionNode(node)) return;
      if (ts.isIdentifier(node)) {
        const symbol = context.checker.getSymbolAtLocation(node);
        const owner = symbol ? context.ownerBySymbol.get(symbol) : undefined;
        if (symbol && owner && owner !== info)
          addCapture(context, info, symbol, owner);
      }
      ts.forEachChild(node, visit);
    };
    visit(info.node.body ?? info.node);
  }
}

function addCapture(
  context: LoweringContext,
  start: FunctionInfo,
  symbol: ts.Symbol,
  owner: FunctionInfo | "entry",
): void {
  let cursor: FunctionInfo | undefined = start;
  while (cursor && cursor !== owner) {
    if (!cursor.captureSymbols.includes(symbol))
      cursor.captureSymbols.push(symbol);
    context.capturedSymbols.add(symbol);
    cursor = cursor.parent;
    if (owner === "entry" && !cursor) break;
  }
}

export function createFunctions(context: LoweringContext): void {
  for (const info of context.infos) {
    const signature = context.checker.getSignatureFromDeclaration(info.node);
    if (!signature)
      context.internal("function signature resolution failed", info.node);
    info.fn.returnType = context.mapType(
      context.checker.getReturnTypeOfSignature(signature),
      info.node,
      true,
    );
    info.fn.parameters = info.node.parameters.map((parameter) =>
      createParameter(context, info, parameter),
    );
  }
  for (const info of context.infos) registerNestedDeclaration(context, info);
}

function createParameter(
  context: LoweringContext,
  info: FunctionInfo,
  parameter: ts.ParameterDeclaration,
): LoParameter {
  if (
    !ts.isIdentifier(parameter.name) ||
    parameter.dotDotDotToken ||
    parameter.initializer ||
    parameter.questionToken
  )
    context.fail(
      "LOTS1007",
      "only required identifier parameters are supported",
      parameter,
    );
  const ordinal = context.nextValueId++;
  const symbol = context.symbolAt(parameter.name);
  const value: LoParameter = {
    id: `param_${ordinal}`,
    name: parameter.name.text,
    cName: `lots_param_${sanitizeIdentifier(parameter.name.text)}_${ordinal}`,
    type: context.mapType(
      context.checker.getTypeAtLocation(parameter),
      parameter,
      false,
    ),
    captured: context.capturedSymbols.has(symbol),
    ownerId: info.fn.id,
    span: sourceSpan(context.source, parameter),
  };
  context.values.set(symbol, value);
  return value;
}

function registerNestedDeclaration(
  context: LoweringContext,
  info: FunctionInfo,
): void {
  if (
    !ts.isFunctionDeclaration(info.node) ||
    !info.node.name ||
    info.node.parent === context.source
  )
    return;
  const symbol = context.symbolAt(info.node.name);
  const ordinal = context.nextValueId++;
  const variable: LoVariable = {
    id: `local_${ordinal}`,
    name: info.node.name.text,
    cName: `lots_local_${sanitizeIdentifier(info.node.name.text)}_${ordinal}`,
    type: context.functionType(info.node),
    mutable: false,
    captured: context.capturedSymbols.has(symbol),
    ownerId: info.parent?.fn.id ?? "entry",
    span: sourceSpan(context.source, info.node.name),
  };
  context.values.set(symbol, variable);
  context.nestedDeclarations.set(symbol, { fn: info.fn, variable });
}

export function lowerFunctionBody(
  context: LoweringContext,
  info: FunctionInfo,
): void {
  context.currentInfo = info;
  const body = info.node.body;
  if (!body) return context.internal("function body missing", info.node);
  if (ts.isBlock(body)) info.fn.body = context.lowerBlock(body, false);
  else {
    const value = context.lowerExpression(body);
    info.fn.body = {
      kind: "block",
      statements: [
        { kind: "return", value, span: sourceSpan(context.source, body) },
      ],
      span: sourceSpan(context.source, body),
    };
  }
}

export function finalizeCaptures(context: LoweringContext): void {
  for (const info of context.infos) {
    for (const symbol of info.captureSymbols) {
      const source = context.values.get(symbol);
      if (!source)
        context.internal("captured binding was not lowered", info.node);
      const owner = context.ownerBySymbol.get(symbol);
      let sourceCaptureIndex: number | undefined;
      if (info.parent && owner !== info.parent) {
        const index = info.parent.captureSymbols.indexOf(symbol);
        if (index < 0)
          context.internal("transitive capture was not propagated", info.node);
        sourceCaptureIndex = index;
      }
      const capture: LoCapture = {
        symbolId: source.id,
        source,
        ...(sourceCaptureIndex !== undefined ? { sourceCaptureIndex } : {}),
      };
      info.fn.captures.push(capture);
    }
  }
}

function validateFunction(context: LoweringContext, node: FunctionNode): void {
  if (
    node.modifiers?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword,
    )
  )
    context.fail("LOTS1017", "async functions are not supported", node);
  if (ts.isFunctionDeclaration(node) && !node.body)
    context.fail(
      "LOTS1010",
      "function overloads and ambient functions are not supported",
      node,
    );
  if (ts.isFunctionExpression(node) && node.name)
    context.fail(
      "LOTS1012",
      "named function expressions are not supported",
      node.name,
    );
}

export function isFunctionNode(node: ts.Node): node is FunctionNode {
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

function sanitizeIdentifier(name: string): string {
  const sanitized = name.replace(/[^A-Za-z0-9_]/gu, "_");
  return /^[A-Za-z_]/u.test(sanitized) ? sanitized : `_${sanitized}`;
}
