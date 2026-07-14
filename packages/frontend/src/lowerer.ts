import ts from "typescript";
import type { LotsDiagnostic } from "@lots/diagnostics";
import {
  VOID_TYPE,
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
import { sourceSpan, type FrontendResult } from "./index.js";

type FunctionNode =
  ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;

interface FunctionInfo {
  node: FunctionNode;
  parent?: FunctionInfo;
  fn: LoFunction;
  captureSymbols: ts.Symbol[];
}

import * as lowerer_statements from "./lowering/statements.js";
import * as lowerer_control from "./lowering/control.js";
import * as lowerer_primary from "./lowering/primary.js";
import * as lowerer_aggregates from "./lowering/aggregates.js";
import * as lowerer_operations from "./lowering/operations.js";
import * as lowerer_types from "./lowering/types.js";

export class Lowerer {
  public nextFunctionId = 1;
  public nextValueId = 1;
  public nextShapeId = 1;
  public readonly infos: FunctionInfo[] = [];
  public readonly infoByNode = new Map<FunctionNode, FunctionInfo>();
  public readonly directFunctions = new Map<ts.Symbol, LoFunction>();
  public readonly nestedDeclarations = new Map<
    ts.Symbol,
    { fn: LoFunction; variable: LoVariable }
  >();
  public readonly values = new Map<ts.Symbol, LoValueSymbol>();
  public readonly ownerBySymbol = new Map<ts.Symbol, FunctionInfo | "entry">();
  public readonly capturedSymbols = new Set<ts.Symbol>();
  public readonly shapes: LoShape[] = [];
  public readonly shapesByKey = new Map<string, LoObjectType>();
  public readonly typeCache = new Map<ts.Type, LoType>();
  public currentInfo: FunctionInfo | undefined;

  constructor(
    public readonly checker: ts.TypeChecker,
    public readonly source: ts.SourceFile,
  ) {}

  lower(): FrontendResult {
    try {
      this.rejectModuleBoundary();
      this.discoverProgram();
      this.analyzeCaptures();
      this.createFunctions();
      const postponed = this.infos.filter((info) =>
        this.hasTopLevelClosureRoot(info),
      );
      for (const info of this.infos) {
        if (!postponed.includes(info)) this.lowerFunctionBody(info);
      }

      this.currentInfo = undefined;
      const statements: LoStatement[] = [];
      for (const statement of this.source.statements) {
        if (ts.isFunctionDeclaration(statement)) continue;
        if (
          ts.isInterfaceDeclaration(statement) ||
          ts.isTypeAliasDeclaration(statement)
        )
          continue;
        statements.push(...this.lowerStatement(statement, true));
      }
      for (const info of postponed) this.lowerFunctionBody(info);
      this.finalizeCaptures();
      const span = sourceSpan(this.source, this.source);
      const module: LoModule = {
        functions: this.infos.map((info) => info.fn),
        entry: { kind: "block", statements, span },
        shapes: this.shapes,
        span,
      };
      return { module, diagnostics: [] };
    } catch (error) {
      if (
        error instanceof Error &&
        "diagnostic" in error &&
        typeof error.diagnostic === "object" &&
        error.diagnostic !== null
      )
        return { diagnostics: [error.diagnostic as LotsDiagnostic] };
      throw error;
    }
  }

  public hasTopLevelClosureRoot(info: FunctionInfo): boolean {
    let root = info;
    while (root.parent) root = root.parent;
    return root.fn.closure;
  }

  public rejectModuleBoundary(): void {
    for (const statement of this.source.statements) {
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
        this.fail(
          "LOTS1002",
          "imports and exports are not supported in Milestone 1",
          statement,
        );
      }
    }
  }

  public discoverProgram(): void {
    const visit = (node: ts.Node, parent: FunctionInfo | undefined): void => {
      let owner = parent;
      if (isFunctionNode(node)) {
        if (
          node.modifiers?.some(
            (modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword,
          )
        ) {
          this.fail("LOTS1017", "async functions are not supported", node);
        }
        if (ts.isFunctionDeclaration(node) && !node.body) {
          this.fail(
            "LOTS1010",
            "function overloads and ambient functions are not supported",
            node,
          );
        }
        if (ts.isFunctionExpression(node) && node.name) {
          this.fail(
            "LOTS1012",
            "named function expressions are not supported",
            node.name,
          );
        }
        const ordinal = this.nextFunctionId++;
        const topLevelDeclaration =
          ts.isFunctionDeclaration(node) && node.parent === this.source;
        const name = functionName(node, ordinal);
        const info: FunctionInfo = {
          node,
          ...(parent ? { parent } : {}),
          fn: {
            id: `fn_${ordinal}`,
            name,
            cName: `${topLevelDeclaration ? "lots_fn" : "lots_closure"}_${sanitizeIdentifier(name)}_${ordinal}`,
            parameters: [],
            returnType: VOID_TYPE,
            body: {
              kind: "block",
              statements: [],
              span: sourceSpan(this.source, node.body ?? node),
            },
            closure: !topLevelDeclaration,
            captures: [],
            span: sourceSpan(this.source, node),
          },
          captureSymbols: [],
        };
        this.infos.push(info);
        this.infoByNode.set(node, info);
        owner = info;
        for (const parameter of node.parameters) {
          if (!ts.isIdentifier(parameter.name)) {
            this.fail(
              "LOTS1007",
              "destructured parameters are not supported",
              parameter.name,
            );
          }
          this.ownerBySymbol.set(this.symbolAt(parameter.name), info);
        }
        if (ts.isFunctionDeclaration(node) && node.name) {
          const symbol = this.symbolAt(node.name);
          if (topLevelDeclaration) this.directFunctions.set(symbol, info.fn);
          else this.ownerBySymbol.set(symbol, parent ?? "entry");
        }
      }

      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
        this.ownerBySymbol.set(this.symbolAt(node.name), owner ?? "entry");
      }
      if (
        ts.isCatchClause(node) &&
        node.variableDeclaration &&
        ts.isIdentifier(node.variableDeclaration.name)
      ) {
        this.ownerBySymbol.set(
          this.symbolAt(node.variableDeclaration.name),
          owner ?? "entry",
        );
      }
      ts.forEachChild(node, (child) => visit(child, owner));
    };
    ts.forEachChild(this.source, (node) => visit(node, undefined));
  }

  public analyzeCaptures(): void {
    for (const info of this.infos) {
      const visit = (node: ts.Node): void => {
        if (node !== info.node && isFunctionNode(node)) return;
        if (ts.isIdentifier(node)) {
          const symbol = this.checker.getSymbolAtLocation(node);
          const owner = symbol ? this.ownerBySymbol.get(symbol) : undefined;
          if (symbol && owner && owner !== info)
            this.addCapture(info, symbol, owner, node);
        }
        ts.forEachChild(node, visit);
      };
      visit(info.node.body ?? info.node);
    }
  }

  public addCapture(
    start: FunctionInfo,
    symbol: ts.Symbol,
    owner: FunctionInfo | "entry",
    node: ts.Node,
  ): void {
    if (owner === "entry" && !start.fn.closure) {
      this.fail(
        "LOTS1013",
        "top-level native functions cannot close over top-level variables",
        node,
      );
    }
    let cursor: FunctionInfo | undefined = start;
    while (cursor && cursor !== owner) {
      if (!cursor.captureSymbols.includes(symbol))
        cursor.captureSymbols.push(symbol);
      this.capturedSymbols.add(symbol);
      cursor = cursor.parent;
      if (owner === "entry" && !cursor) break;
    }
  }

  public createFunctions(): void {
    for (const info of this.infos) {
      const signature = this.checker.getSignatureFromDeclaration(info.node);
      if (!signature)
        this.internal("function signature resolution failed", info.node);
      info.fn.returnType = this.mapType(
        this.checker.getReturnTypeOfSignature(signature),
        info.node,
        true,
      );
      info.fn.parameters = info.node.parameters.map((parameter) => {
        if (
          !ts.isIdentifier(parameter.name) ||
          parameter.dotDotDotToken ||
          parameter.initializer ||
          parameter.questionToken
        ) {
          this.fail(
            "LOTS1007",
            "only required identifier parameters are supported",
            parameter,
          );
        }
        const ordinal = this.nextValueId++;
        const symbol = this.symbolAt(parameter.name);
        const value: LoParameter = {
          id: `param_${ordinal}`,
          name: parameter.name.text,
          cName: `lots_param_${sanitizeIdentifier(parameter.name.text)}_${ordinal}`,
          type: this.mapType(
            this.checker.getTypeAtLocation(parameter),
            parameter,
            false,
          ),
          captured: this.capturedSymbols.has(symbol),
          ownerId: info.fn.id,
          span: sourceSpan(this.source, parameter),
        };
        this.values.set(symbol, value);
        return value;
      });
    }

    for (const info of this.infos) {
      if (
        ts.isFunctionDeclaration(info.node) &&
        info.node.name &&
        info.node.parent !== this.source
      ) {
        const symbol = this.symbolAt(info.node.name);
        const ordinal = this.nextValueId++;
        const variable: LoVariable = {
          id: `local_${ordinal}`,
          name: info.node.name.text,
          cName: `lots_local_${sanitizeIdentifier(info.node.name.text)}_${ordinal}`,
          type: this.functionType(info.node),
          mutable: false,
          captured: this.capturedSymbols.has(symbol),
          ownerId: info.parent?.fn.id ?? "entry",
          span: sourceSpan(this.source, info.node.name),
        };
        this.values.set(symbol, variable);
        this.nestedDeclarations.set(symbol, { fn: info.fn, variable });
      }
    }
  }

  public lowerFunctionBody(info: FunctionInfo): void {
    this.currentInfo = info;
    const body = info.node.body;
    if (!body) return this.internal("function body missing", info.node);
    if (ts.isBlock(body)) {
      info.fn.body = this.lowerBlock(body, false);
    } else {
      const value = this.lowerExpression(body);
      info.fn.body = {
        kind: "block",
        statements: [
          { kind: "return", value, span: sourceSpan(this.source, body) },
        ],
        span: sourceSpan(this.source, body),
      };
    }
  }

  public finalizeCaptures(): void {
    for (const info of this.infos) {
      for (const symbol of info.captureSymbols) {
        const source = this.values.get(symbol);
        if (!source)
          this.internal("captured binding was not lowered", info.node);
        const owner = this.ownerBySymbol.get(symbol);
        let sourceCaptureIndex: number | undefined;
        if (info.parent && owner !== info.parent) {
          const index = info.parent.captureSymbols.indexOf(symbol);
          if (index < 0)
            this.internal("transitive capture was not propagated", info.node);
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

  public lowerBlock(node: ts.Block, topLevel: boolean): LoBlock {
    return lowerer_statements.lowerBlock(this, node, topLevel);
  }

  public lowerStatement(node: ts.Statement, topLevel: boolean): LoStatement[] {
    return lowerer_statements.lowerStatement(this, node, topLevel);
  }

  public lowerNestedDeclaration(node: ts.FunctionDeclaration): LoStatement {
    return lowerer_statements.lowerNestedDeclaration(this, node);
  }

  public lowerVariables(node: ts.VariableStatement): LoStatement[] {
    return lowerer_statements.lowerVariables(this, node);
  }

  public lowerExpressionStatement(node: ts.ExpressionStatement): LoStatement {
    return lowerer_statements.lowerExpressionStatement(this, node);
  }

  public lowerFor(node: ts.ForStatement, topLevel: boolean): LoStatement {
    return lowerer_control.lowerFor(this, node, topLevel);
  }

  public lowerTry(node: ts.TryStatement, topLevel: boolean): LoStatement {
    return lowerer_control.lowerTry(this, node, topLevel);
  }

  public validateFinallyRegion(node: ts.TryStatement): void {
    return lowerer_control.validateFinallyRegion(this, node);
  }

  public asBlock(node: ts.Statement, topLevel: boolean): LoBlock {
    return lowerer_control.asBlock(this, node, topLevel);
  }

  public lowerConsoleLog(node: ts.CallExpression): LoStatement {
    return lowerer_control.lowerConsoleLog(this, node);
  }

  public lowerCondition(node: ts.Expression): LoExpression {
    return lowerer_control.lowerCondition(this, node);
  }

  public lowerExpression(node: ts.Expression): LoExpression {
    return lowerer_primary.lowerExpression(this, node);
  }

  public lowerArrayLiteral(node: ts.ArrayLiteralExpression): LoExpression {
    return lowerer_aggregates.lowerArrayLiteral(this, node);
  }

  public lowerObjectLiteral(node: ts.ObjectLiteralExpression): LoExpression {
    return lowerer_aggregates.lowerObjectLiteral(this, node);
  }

  public lowerPropertyRead(node: ts.PropertyAccessExpression): LoExpression {
    return lowerer_aggregates.lowerPropertyRead(this, node);
  }

  public lowerBinary(node: ts.BinaryExpression): LoExpression {
    return lowerer_operations.lowerBinary(this, node);
  }

  public lowerCall(node: ts.CallExpression): LoExpression {
    return lowerer_operations.lowerCall(this, node);
  }

  public lowerArguments(
    node: ts.CallExpression,
    parameters: LoType[],
    name: string,
  ): LoExpression[] {
    return lowerer_operations.lowerArguments(this, node, parameters, name);
  }

  public lowerNew(node: ts.NewExpression): LoExpression {
    return lowerer_operations.lowerNew(this, node);
  }

  public lowerUpdate(
    operand: ts.Expression,
    token: ts.SyntaxKind,
    prefix: boolean,
    whole: ts.Node,
  ): LoExpression {
    return lowerer_operations.lowerUpdate(this, operand, token, prefix, whole);
  }

  public closureExpression(fn: LoFunction, node: ts.Node): LoExpression {
    return lowerer_operations.closureExpression(this, fn, node);
  }

  public targetFor(symbol: ts.Symbol, value: LoValueSymbol): LoTarget {
    return lowerer_operations.targetFor(this, symbol, value);
  }

  public resolveTarget(node: ts.Identifier): LoTarget {
    return lowerer_operations.resolveTarget(this, node);
  }

  public functionType(node: FunctionNode): LoFunctionType {
    return lowerer_operations.functionType(this, node);
  }

  public mapType(type: ts.Type, node: ts.Node, allowVoid: boolean): LoType {
    return lowerer_types.mapType(this, type, node, allowVoid);
  }

  public mapObjectType(type: ts.Type, node: ts.Node): LoObjectType {
    return lowerer_types.mapObjectType(this, type, node);
  }

  public shape(id: string, node: ts.Node): LoShape {
    return lowerer_types.shape(this, id, node);
  }

  public objectProperty(type: LoType, name: string, node: ts.Node) {
    return lowerer_types.objectProperty(this, type, name, node);
  }

  public requireKind(
    type: LoType,
    kind: LoType["kind"],
    node: ts.Node,
    context: string,
  ): void {
    return lowerer_types.requireKind(this, type, kind, node, context);
  }

  public requireCompatible(
    expected: LoType,
    actual: LoType,
    node: ts.Node,
  ): void {
    return lowerer_types.requireCompatible(this, expected, actual, node);
  }

  public isConsoleLog(node: ts.CallExpression): boolean {
    return lowerer_types.isConsoleLog(this, node);
  }

  public symbolAt(node: ts.Node): ts.Symbol {
    return lowerer_types.symbolAt(this, node);
  }

  public fail(
    code: LotsDiagnostic["code"],
    message: string,
    node: ts.Node,
  ): never {
    return lowerer_types.fail(this, code, message, node);
  }

  public internal(message: string, node: ts.Node): never {
    return lowerer_types.internal(this, message, node);
  }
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

function sanitizeIdentifier(name: string): string {
  const sanitized = name.replace(/[^A-Za-z0-9_]/gu, "_");
  return /^[A-Za-z_]/u.test(sanitized) ? sanitized : `_${sanitized}`;
}
