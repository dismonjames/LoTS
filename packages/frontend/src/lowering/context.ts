import ts from "typescript";
import type { LotsDiagnostic } from "@lots/diagnostics";
import type {
  LoBlock,
  LoExpression,
  LoFunction,
  LoFunctionType,
  LoObjectType,
  LoShape,
  LoStatement,
  LoTarget,
  LoType,
  LoValueSymbol,
  LoVariable,
} from "@lots/loir";
import type { FunctionInfo, FunctionNode } from "./model.js";
import * as statements from "./statements.js";
import * as assignments from "./assignments.js";
import * as control from "./control.js";
import * as primary from "./primary.js";
import * as aggregates from "./aggregates.js";
import * as operations from "./operations.js";
import * as calls from "./calls.js";
import * as types from "./types.js";

export class LoweringContext {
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

  lowerBlock(node: ts.Block, topLevel: boolean): LoBlock {
    return statements.lowerBlock(this, node, topLevel);
  }
  lowerStatement(node: ts.Statement, topLevel: boolean): LoStatement[] {
    return statements.lowerStatement(this, node, topLevel);
  }
  lowerNestedDeclaration(node: ts.FunctionDeclaration): LoStatement {
    return statements.lowerNestedDeclaration(this, node);
  }
  lowerVariables(node: ts.VariableStatement): LoStatement[] {
    return statements.lowerVariables(this, node);
  }
  lowerExpressionStatement(node: ts.ExpressionStatement): LoStatement {
    return assignments.lowerExpressionStatement(this, node);
  }
  lowerFor(node: ts.ForStatement, topLevel: boolean): LoStatement {
    return control.lowerFor(this, node, topLevel);
  }
  lowerTry(node: ts.TryStatement, topLevel: boolean): LoStatement {
    return control.lowerTry(this, node, topLevel);
  }
  validateFinallyRegion(node: ts.TryStatement): void {
    control.validateFinallyRegion(this, node);
  }
  asBlock(node: ts.Statement, topLevel: boolean): LoBlock {
    return control.asBlock(this, node, topLevel);
  }
  lowerConsoleLog(node: ts.CallExpression): LoStatement {
    return control.lowerConsoleLog(this, node);
  }
  lowerCondition(node: ts.Expression): LoExpression {
    return control.lowerCondition(this, node);
  }
  lowerExpression(node: ts.Expression): LoExpression {
    return primary.lowerExpression(this, node);
  }
  lowerArrayLiteral(node: ts.ArrayLiteralExpression): LoExpression {
    return aggregates.lowerArrayLiteral(this, node);
  }
  lowerObjectLiteral(node: ts.ObjectLiteralExpression): LoExpression {
    return aggregates.lowerObjectLiteral(this, node);
  }
  lowerPropertyRead(node: ts.PropertyAccessExpression): LoExpression {
    return aggregates.lowerPropertyRead(this, node);
  }
  lowerBinary(node: ts.BinaryExpression): LoExpression {
    return operations.lowerBinary(this, node);
  }
  lowerCall(node: ts.CallExpression): LoExpression {
    return calls.lowerCall(this, node);
  }
  lowerArguments(
    node: ts.CallExpression,
    parameters: LoType[],
    name: string,
  ): LoExpression[] {
    return calls.lowerArguments(this, node, parameters, name);
  }
  lowerNew(node: ts.NewExpression): LoExpression {
    return calls.lowerNew(this, node);
  }
  lowerUpdate(
    operand: ts.Expression,
    token: ts.SyntaxKind,
    prefix: boolean,
    whole: ts.Node,
  ): LoExpression {
    return operations.lowerUpdate(this, operand, token, prefix, whole);
  }
  closureExpression(fn: LoFunction, node: ts.Node): LoExpression {
    return operations.closureExpression(this, fn, node);
  }
  targetFor(symbol: ts.Symbol, value: LoValueSymbol): LoTarget {
    return operations.targetFor(this, symbol, value);
  }
  resolveTarget(node: ts.Identifier): LoTarget {
    return operations.resolveTarget(this, node);
  }
  functionType(node: FunctionNode): LoFunctionType {
    return operations.functionType(this, node);
  }
  mapType(type: ts.Type, node: ts.Node, allowVoid: boolean): LoType {
    return types.mapType(this, type, node, allowVoid);
  }
  mapObjectType(type: ts.Type, node: ts.Node): LoObjectType {
    return types.mapObjectType(this, type, node);
  }
  shape(id: string, node: ts.Node): LoShape {
    return types.shape(this, id, node);
  }
  objectProperty(type: LoType, name: string, node: ts.Node) {
    return types.objectProperty(this, type, name, node);
  }
  requireKind(
    type: LoType,
    kind: LoType["kind"],
    node: ts.Node,
    label: string,
  ): void {
    types.requireKind(this, type, kind, node, label);
  }
  requireCompatible(expected: LoType, actual: LoType, node: ts.Node): void {
    types.requireCompatible(this, expected, actual, node);
  }
  isConsoleLog(node: ts.CallExpression): boolean {
    return types.isConsoleLog(this, node);
  }
  symbolAt(node: ts.Node): ts.Symbol {
    return types.symbolAt(this, node);
  }
  fail(code: LotsDiagnostic["code"], message: string, node: ts.Node): never {
    return types.fail(this, code, message, node);
  }
  internal(message: string, node: ts.Node): never {
    return types.internal(this, message, node);
  }
}
