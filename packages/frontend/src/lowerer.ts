import ts from "typescript";
import type { LotsDiagnostic } from "@lots/diagnostics";
import {
  BOOLEAN_TYPE,
  NULL_TYPE,
  NUMBER_TYPE,
  STRING_TYPE,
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
import { sourceSpan, type FrontendResult } from "./index.js";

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

export class Lowerer {
  private nextFunctionId = 1;
  private nextValueId = 1;
  private nextShapeId = 1;
  private readonly infos: FunctionInfo[] = [];
  private readonly infoByNode = new Map<FunctionNode, FunctionInfo>();
  private readonly directFunctions = new Map<ts.Symbol, LoFunction>();
  private readonly nestedDeclarations = new Map<
    ts.Symbol,
    { fn: LoFunction; variable: LoVariable }
  >();
  private readonly values = new Map<ts.Symbol, LoValueSymbol>();
  private readonly ownerBySymbol = new Map<ts.Symbol, FunctionInfo | "entry">();
  private readonly capturedSymbols = new Set<ts.Symbol>();
  private readonly shapes: LoShape[] = [];
  private readonly shapesByKey = new Map<string, LoObjectType>();
  private readonly typeCache = new Map<ts.Type, LoType>();
  private currentInfo: FunctionInfo | undefined;

  constructor(
    private readonly checker: ts.TypeChecker,
    private readonly source: ts.SourceFile,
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
      if (error instanceof LoweringFailure)
        return { diagnostics: [error.diagnostic] };
      throw error;
    }
  }

  private hasTopLevelClosureRoot(info: FunctionInfo): boolean {
    let root = info;
    while (root.parent) root = root.parent;
    return root.fn.closure;
  }

  private rejectModuleBoundary(): void {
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

  private discoverProgram(): void {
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

  private analyzeCaptures(): void {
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

  private addCapture(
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

  private createFunctions(): void {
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

  private lowerFunctionBody(info: FunctionInfo): void {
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

  private finalizeCaptures(): void {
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

  private lowerBlock(node: ts.Block, topLevel: boolean): LoBlock {
    const statements: LoStatement[] = [];
    for (const statement of node.statements) {
      statements.push(...this.lowerStatement(statement, topLevel));
    }
    return { kind: "block", statements, span: sourceSpan(this.source, node) };
  }

  private lowerStatement(node: ts.Statement, topLevel: boolean): LoStatement[] {
    if (ts.isVariableStatement(node)) return this.lowerVariables(node);
    if (ts.isFunctionDeclaration(node))
      return [this.lowerNestedDeclaration(node)];
    if (ts.isExpressionStatement(node))
      return [this.lowerExpressionStatement(node)];
    if (ts.isBlock(node)) return [this.lowerBlock(node, topLevel)];
    if (ts.isIfStatement(node)) {
      const condition = this.lowerExpression(node.expression);
      this.requireKind(
        condition.type,
        "boolean",
        node.expression,
        "if condition",
      );
      const result: Extract<LoStatement, { kind: "if" }> = {
        kind: "if",
        condition,
        thenBlock: this.asBlock(node.thenStatement, topLevel),
        span: sourceSpan(this.source, node),
      };
      if (node.elseStatement)
        result.elseBlock = this.asBlock(node.elseStatement, topLevel);
      return [result];
    }
    if (ts.isWhileStatement(node)) {
      const condition = this.lowerExpression(node.expression);
      this.requireKind(
        condition.type,
        "boolean",
        node.expression,
        "while condition",
      );
      return [
        {
          kind: "while",
          condition,
          body: this.asBlock(node.statement, topLevel),
          span: sourceSpan(this.source, node),
        },
      ];
    }
    if (ts.isForStatement(node)) return [this.lowerFor(node, topLevel)];
    if (ts.isReturnStatement(node)) {
      if (topLevel)
        this.fail("LOTS1007", "top-level return is not supported", node);
      const result: Extract<LoStatement, { kind: "return" }> = {
        kind: "return",
        span: sourceSpan(this.source, node),
      };
      if (node.expression) result.value = this.lowerExpression(node.expression);
      return [result];
    }
    if (ts.isThrowStatement(node)) {
      if (!node.expression)
        this.fail("LOTS1018", "throw requires a value", node);
      return [
        {
          kind: "throw",
          value: this.lowerExpression(node.expression),
          span: sourceSpan(this.source, node),
        },
      ];
    }
    if (ts.isTryStatement(node)) return [this.lowerTry(node, topLevel)];
    if (ts.isClassDeclaration(node)) {
      this.fail("LOTS1020", "classes are not supported in Milestone 1", node);
    }
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
      return [];
    if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) {
      this.fail("LOTS1007", `${syntaxName(node.kind)} is not supported`, node);
    }
    return this.fail(
      "LOTS1007",
      `unsupported syntax: ${syntaxName(node.kind)}`,
      node,
    );
  }

  private lowerNestedDeclaration(node: ts.FunctionDeclaration): LoStatement {
    if (!node.name) return this.internal("nested function has no name", node);
    const record = this.nestedDeclarations.get(this.symbolAt(node.name));
    if (!record)
      this.fail(
        "LOTS1011",
        "nested function declaration was not registered",
        node,
      );
    return {
      kind: "variable",
      variable: record.variable,
      initializer: this.closureExpression(record.fn, node),
      span: sourceSpan(this.source, node),
    };
  }

  private lowerVariables(node: ts.VariableStatement): LoStatement[] {
    if (
      (node.declarationList.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) ===
      0
    ) {
      this.fail("LOTS1007", "var is not supported; use let or const", node);
    }
    const mutable = (node.declarationList.flags & ts.NodeFlags.Const) === 0;
    return node.declarationList.declarations.map((declaration) => {
      if (!ts.isIdentifier(declaration.name)) {
        this.fail(
          "LOTS1007",
          "destructuring declarations are not supported",
          declaration.name,
        );
      }
      if (!declaration.initializer) {
        this.fail("LOTS2002", "variables require an initializer", declaration);
      }
      const symbol = this.symbolAt(declaration.name);
      const type = this.mapType(
        this.checker.getTypeAtLocation(declaration),
        declaration,
        false,
      );
      const initializer = this.lowerExpression(declaration.initializer);
      this.requireCompatible(type, initializer.type, declaration.initializer);
      const ordinal = this.nextValueId++;
      const variable: LoVariable = {
        id: `local_${ordinal}`,
        name: declaration.name.text,
        cName: `lots_local_${sanitizeIdentifier(declaration.name.text)}_${ordinal}`,
        type,
        mutable,
        captured: this.capturedSymbols.has(symbol),
        ownerId: this.currentInfo?.fn.id ?? "entry",
        span: sourceSpan(this.source, declaration),
      };
      this.values.set(symbol, variable);
      return {
        kind: "variable",
        variable,
        initializer,
        span: sourceSpan(this.source, declaration),
      };
    });
  }

  private lowerExpressionStatement(node: ts.ExpressionStatement): LoStatement {
    const expression = node.expression;
    if (ts.isCallExpression(expression) && this.isConsoleLog(expression)) {
      return this.lowerConsoleLog(expression);
    }
    if (
      ts.isBinaryExpression(expression) &&
      isAssignmentToken(expression.operatorToken.kind)
    ) {
      const value = this.lowerExpression(expression.right);
      if (ts.isIdentifier(expression.left)) {
        const target = this.resolveTarget(expression.left);
        if ("mutable" in target.symbol && !target.symbol.mutable) {
          this.fail(
            "LOTS2003",
            `cannot assign to const '${target.symbol.name}'`,
            expression.left,
          );
        }
        this.requireCompatible(
          target.symbol.type,
          value.type,
          expression.right,
        );
        if (expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken) {
          this.requireKind(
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
          span: sourceSpan(this.source, node),
        };
      }
      if (expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken) {
        this.fail(
          "LOTS1007",
          "compound assignment is only supported for variables",
          expression.left,
        );
      }
      if (ts.isPropertyAccessExpression(expression.left)) {
        const object = this.lowerExpression(expression.left.expression);
        const property = this.objectProperty(
          object.type,
          expression.left.name.text,
          expression.left,
        );
        this.requireCompatible(property.type, value.type, expression.right);
        return {
          kind: "property-assignment",
          object,
          shapeId: object.type.kind === "object" ? object.type.shapeId : "",
          property: property.name,
          slot: property.slot,
          value,
          span: sourceSpan(this.source, node),
        };
      }
      if (ts.isElementAccessExpression(expression.left)) {
        const array = this.lowerExpression(expression.left.expression);
        if (!expression.left.argumentExpression) {
          this.fail(
            "LOTS1023",
            "array assignment requires an index",
            expression.left,
          );
        }
        this.requireKind(
          array.type,
          "array",
          expression.left.expression,
          "indexed assignment",
        );
        const index = this.lowerExpression(expression.left.argumentExpression);
        this.requireKind(
          index.type,
          "number",
          expression.left.argumentExpression,
          "array index",
        );
        if (array.type.kind === "array")
          this.requireCompatible(
            array.type.elementType,
            value.type,
            expression.right,
          );
        return {
          kind: "index-assignment",
          array,
          index,
          value,
          span: sourceSpan(this.source, node),
        };
      }
      this.fail("LOTS1023", "unsupported assignment target", expression.left);
    }
    return {
      kind: "expression",
      expression: this.lowerExpression(expression),
      span: sourceSpan(this.source, node),
    };
  }

  private lowerFor(node: ts.ForStatement, topLevel: boolean): LoStatement {
    let initializer: LoStatement | undefined;
    let condition: LoExpression | undefined;
    let incrementor: LoStatement | undefined;
    if (node.initializer) {
      if (ts.isVariableDeclarationList(node.initializer)) {
        if (node.initializer.declarations.length !== 1) {
          this.fail(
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
        initializer = this.lowerVariables(fake)[0];
      } else {
        const fake = ts.factory.createExpressionStatement(node.initializer);
        ts.setTextRange(fake, node.initializer);
        initializer = this.lowerExpressionStatement(fake);
      }
    }
    if (node.condition) {
      condition = this.lowerExpression(node.condition);
      this.requireKind(
        condition.type,
        "boolean",
        node.condition,
        "for condition",
      );
    }
    if (node.incrementor) {
      const fake = ts.factory.createExpressionStatement(node.incrementor);
      ts.setTextRange(fake, node.incrementor);
      incrementor = this.lowerExpressionStatement(fake);
    }
    return {
      kind: "for",
      ...(initializer ? { initializer } : {}),
      ...(condition ? { condition } : {}),
      ...(incrementor ? { incrementor } : {}),
      body: this.asBlock(node.statement, topLevel),
      span: sourceSpan(this.source, node),
    };
  }

  private lowerTry(node: ts.TryStatement, topLevel: boolean): LoStatement {
    if (node.finallyBlock) this.validateFinallyRegion(node);
    const result: Extract<LoStatement, { kind: "try" }> = {
      kind: "try",
      tryBlock: this.lowerBlock(node.tryBlock, topLevel),
      span: sourceSpan(this.source, node),
    };
    if (node.catchClause) {
      if (
        !node.catchClause.variableDeclaration ||
        !ts.isIdentifier(node.catchClause.variableDeclaration.name)
      ) {
        this.fail(
          "LOTS1019",
          "catch requires an identifier binding",
          node.catchClause,
        );
      }
      const name = node.catchClause.variableDeclaration.name;
      const symbol = this.symbolAt(name);
      const ordinal = this.nextValueId++;
      const variable: LoVariable = {
        id: `local_${ordinal}`,
        name: name.text,
        cName: `lots_local_${sanitizeIdentifier(name.text)}_${ordinal}`,
        type: VALUE_TYPE,
        mutable: true,
        captured: this.capturedSymbols.has(symbol),
        ownerId: this.currentInfo?.fn.id ?? "entry",
        span: sourceSpan(this.source, name),
      };
      this.values.set(symbol, variable);
      result.catchVariable = variable;
      result.catchBlock = this.lowerBlock(node.catchClause.block, topLevel);
    }
    if (node.finallyBlock)
      result.finallyBlock = this.lowerBlock(node.finallyBlock, topLevel);
    return result;
  }

  private validateFinallyRegion(node: ts.TryStatement): void {
    const inspect = (child: ts.Node): void => {
      if (child !== node && isFunctionNode(child)) return;
      if (
        ts.isReturnStatement(child) ||
        ts.isBreakStatement(child) ||
        ts.isContinueStatement(child)
      ) {
        this.fail(
          "LOTS1016",
          `${syntaxName(child.kind)} crossing a finally region is not supported`,
          child,
        );
      }
      ts.forEachChild(child, inspect);
    };
    inspect(node);
  }

  private asBlock(node: ts.Statement, topLevel: boolean): LoBlock {
    if (ts.isBlock(node)) return this.lowerBlock(node, topLevel);
    return {
      kind: "block",
      statements: this.lowerStatement(node, topLevel),
      span: sourceSpan(this.source, node),
    };
  }

  private lowerConsoleLog(node: ts.CallExpression): LoStatement {
    if (node.arguments.length !== 1) {
      this.fail("LOTS1008", "console.log requires exactly one argument", node);
    }
    const argument = node.arguments[0];
    if (!argument) this.internal("console.log argument missing", node);
    return {
      kind: "console-log",
      value: this.lowerExpression(argument),
      span: sourceSpan(this.source, node),
    };
  }

  private lowerExpression(node: ts.Expression): LoExpression {
    if (ts.isParenthesizedExpression(node))
      return this.lowerExpression(node.expression);
    if (ts.isNumericLiteral(node)) {
      return {
        kind: "number",
        value: Number(node.text),
        type: NUMBER_TYPE,
        span: sourceSpan(this.source, node),
      };
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      return {
        kind: "string",
        value: node.text,
        type: STRING_TYPE,
        span: sourceSpan(this.source, node),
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
        span: sourceSpan(this.source, node),
      };
    }
    if (node.kind === ts.SyntaxKind.NullKeyword) {
      return {
        kind: "null",
        type: NULL_TYPE,
        span: sourceSpan(this.source, node),
      };
    }
    if (node.kind === ts.SyntaxKind.ThisKeyword) {
      this.fail("LOTS1014", "lexical this is not supported", node);
    }
    if (ts.isIdentifier(node)) {
      if (node.text === "arguments") {
        this.fail("LOTS1015", "arguments is not supported", node);
      }
      const symbol = this.symbolAt(node);
      const target = this.values.get(symbol);
      if (target) {
        return {
          kind: "reference",
          target: this.targetFor(symbol, target),
          type: target.type,
          span: sourceSpan(this.source, node),
        };
      }
      const direct = this.directFunctions.get(symbol);
      if (direct) return this.closureExpression(direct, node);
      this.fail(
        "LOTS2004",
        `identifier is not a supported value: ${node.text}`,
        node,
      );
    }
    if (ts.isArrayLiteralExpression(node)) return this.lowerArrayLiteral(node);
    if (ts.isObjectLiteralExpression(node))
      return this.lowerObjectLiteral(node);
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      const info = this.infoByNode.get(node);
      if (!info) this.internal("closure function was not discovered", node);
      return this.closureExpression(info.fn, node);
    }
    if (ts.isPropertyAccessExpression(node))
      return this.lowerPropertyRead(node);
    if (ts.isElementAccessExpression(node)) {
      const array = this.lowerExpression(node.expression);
      this.requireKind(array.type, "array", node.expression, "indexed read");
      if (!node.argumentExpression)
        this.fail("LOTS1023", "array read requires an index", node);
      const index = this.lowerExpression(node.argumentExpression);
      this.requireKind(
        index.type,
        "number",
        node.argumentExpression,
        "array index",
      );
      if (array.type.kind !== "array")
        this.internal("array type narrowing failed", node);
      return {
        kind: "index",
        array,
        index,
        type: array.type.elementType,
        span: sourceSpan(this.source, node),
      };
    }
    if (ts.isPrefixUnaryExpression(node)) {
      if (
        node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken
      ) {
        return this.lowerUpdate(node.operand, node.operator, true, node);
      }
      const operator = unaryOperator(node.operator, () =>
        this.fail(
          "LOTS1007",
          `unsupported unary operator: ${ts.tokenToString(node.operator) ?? "unknown"}`,
          node,
        ),
      );
      const operand = this.lowerExpression(node.operand);
      this.requireKind(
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
        span: sourceSpan(this.source, node),
      };
    }
    if (ts.isPostfixUnaryExpression(node)) {
      return this.lowerUpdate(node.operand, node.operator, false, node);
    }
    if (ts.isBinaryExpression(node)) return this.lowerBinary(node);
    if (ts.isCallExpression(node)) return this.lowerCall(node);
    if (ts.isNewExpression(node)) return this.lowerNew(node);
    if (ts.isTemplateExpression(node)) {
      this.fail("LOTS1021", "template interpolation is not supported", node);
    }
    return this.fail(
      "LOTS1007",
      `unsupported expression: ${syntaxName(node.kind)}`,
      node,
    );
  }

  private lowerArrayLiteral(node: ts.ArrayLiteralExpression): LoExpression {
    if (node.elements.some(ts.isSpreadElement)) {
      this.fail("LOTS1022", "array spread is not supported", node);
    }
    const contextual = this.checker.getContextualType(node);
    const type = this.mapType(
      contextual ?? this.checker.getTypeAtLocation(node),
      node,
      false,
    );
    this.requireKind(type, "array", node, "array literal");
    if (type.kind !== "array")
      this.internal("array type narrowing failed", node);
    const elements = node.elements.map((element) => {
      if (ts.isOmittedExpression(element))
        this.fail("LOTS1022", "array holes are not supported", element);
      const value = this.lowerExpression(element);
      this.requireCompatible(type.elementType, value.type, element);
      return value;
    });
    return {
      kind: "array",
      elements,
      type,
      span: sourceSpan(this.source, node),
    };
  }

  private lowerObjectLiteral(node: ts.ObjectLiteralExpression): LoExpression {
    const type = this.mapType(
      this.checker.getContextualType(node) ??
        this.checker.getTypeAtLocation(node),
      node,
      false,
    );
    this.requireKind(type, "object", node, "object literal");
    if (type.kind !== "object")
      this.internal("object type narrowing failed", node);
    const shape = this.shape(type.shapeId, node);
    const properties = node.properties.map((property) => {
      if (ts.isSpreadAssignment(property)) {
        this.fail("LOTS1025", "object spread is not supported", property);
      }
      if (
        ts.isMethodDeclaration(property) ||
        ts.isGetAccessorDeclaration(property) ||
        ts.isSetAccessorDeclaration(property)
      ) {
        this.fail(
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
          this.internal(`shape property '${name}' was not found`, property);
        const symbol = this.checker.getShorthandAssignmentValueSymbol(property);
        if (!symbol)
          this.internal(
            "shorthand property value symbol was not resolved",
            property,
          );
        const target = this.values.get(symbol);
        if (!target)
          this.fail(
            "LOTS2004",
            `identifier is not a supported value: ${name}`,
            property.name,
          );
        const value: LoExpression = {
          kind: "reference",
          target: this.targetFor(symbol, target),
          type: target.type,
          span: sourceSpan(this.source, property.name),
        };
        this.requireCompatible(metadata.type, value.type, property.name);
        return { name, slot: metadata.slot, value };
      }
      if (!ts.isPropertyAssignment(property)) {
        return this.fail("LOTS1025", "unsupported object property", property);
      }
      if (property.name && ts.isComputedPropertyName(property.name)) {
        this.fail(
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
        this.internal(`shape property '${name}' was not found`, property);
      const value = this.lowerExpression(property.initializer);
      this.requireCompatible(metadata.type, value.type, property.initializer);
      return { name, slot: metadata.slot, value };
    });
    return {
      kind: "object",
      shapeId: shape.id,
      cShapeName: shape.cName,
      properties,
      type,
      span: sourceSpan(this.source, node),
    };
  }

  private lowerPropertyRead(node: ts.PropertyAccessExpression): LoExpression {
    const object = this.lowerExpression(node.expression);
    if (
      node.name.text === "length" &&
      (object.type.kind === "string" || object.type.kind === "array")
    ) {
      return {
        kind: "length",
        value: object,
        targetKind: object.type.kind,
        type: NUMBER_TYPE,
        span: sourceSpan(this.source, node),
      };
    }
    if (object.type.kind === "value" && node.name.text === "message") {
      return {
        kind: "error-message",
        error: object,
        type: STRING_TYPE,
        span: sourceSpan(this.source, node),
      };
    }
    const property = this.objectProperty(object.type, node.name.text, node);
    return {
      kind: "property",
      object,
      shapeId: object.type.kind === "object" ? object.type.shapeId : "",
      property: property.name,
      slot: property.slot,
      type: property.type,
      span: sourceSpan(this.source, node),
    };
  }

  private lowerBinary(node: ts.BinaryExpression): LoExpression {
    if (isAssignmentToken(node.operatorToken.kind)) {
      this.fail(
        "LOTS1007",
        "assignments are only supported as standalone statements",
        node,
      );
    }
    const operator = binaryOperator(node.operatorToken.kind, node, (message) =>
      this.fail("LOTS1007", message, node),
    );
    const left = this.lowerExpression(node.left);
    const right = this.lowerExpression(node.right);
    const equality = operator === "===" || operator === "!==";
    const ordering =
      operator === "<" ||
      operator === "<=" ||
      operator === ">" ||
      operator === ">=";
    const logical = operator === "&&" || operator === "||";
    if (logical) {
      this.requireKind(left.type, "boolean", node.left, "logical expression");
      this.requireKind(right.type, "boolean", node.right, "logical expression");
    } else if (equality) {
      this.requireCompatible(left.type, right.type, node);
    } else if (
      operator === "+" &&
      left.type.kind === "string" &&
      right.type.kind === "string"
    ) {
      // String concatenation is the only non-numeric arithmetic operation.
    } else {
      this.requireKind(left.type, "number", node.left, "numeric expression");
      this.requireKind(right.type, "number", node.right, "numeric expression");
    }
    const type =
      equality || ordering || logical
        ? BOOLEAN_TYPE
        : left.type.kind === "string"
          ? STRING_TYPE
          : NUMBER_TYPE;
    return {
      kind: "binary",
      operator,
      left,
      right,
      type,
      span: sourceSpan(this.source, node),
    };
  }

  private lowerCall(node: ts.CallExpression): LoExpression {
    if (this.isConsoleLog(node)) {
      this.fail(
        "LOTS1008",
        "console.log is only supported as a standalone statement",
        node,
      );
    }
    if (
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "push"
    ) {
      const array = this.lowerExpression(node.expression.expression);
      this.requireKind(
        array.type,
        "array",
        node.expression.expression,
        "array push",
      );
      if (node.arguments.length !== 1)
        this.fail("LOTS1027", "array.push requires one argument", node);
      const argument = node.arguments[0];
      if (!argument || array.type.kind !== "array")
        this.internal("array.push lowering failed", node);
      const value = this.lowerExpression(argument);
      this.requireCompatible(array.type.elementType, value.type, argument);
      return {
        kind: "array-push",
        array,
        value,
        type: NUMBER_TYPE,
        span: sourceSpan(this.source, node),
      };
    }
    if (ts.isIdentifier(node.expression)) {
      const symbol = this.symbolAt(node.expression);
      const direct = this.directFunctions.get(symbol);
      if (direct) {
        const args = this.lowerArguments(
          node,
          direct.parameters.map((parameter) => parameter.type),
          direct.name,
        );
        return {
          kind: "call",
          functionId: direct.id,
          cName: direct.cName,
          arguments: args,
          type: direct.returnType,
          span: sourceSpan(this.source, node),
        };
      }
    }
    const callee = this.lowerExpression(node.expression);
    this.requireKind(callee.type, "function", node.expression, "indirect call");
    if (callee.type.kind !== "function")
      this.internal("function type narrowing failed", node);
    const args = this.lowerArguments(node, callee.type.parameters, "closure");
    return {
      kind: "indirect-call",
      callee,
      arguments: args,
      type: callee.type.returnType,
      span: sourceSpan(this.source, node),
    };
  }

  private lowerArguments(
    node: ts.CallExpression,
    parameters: LoType[],
    name: string,
  ): LoExpression[] {
    if (node.arguments.length !== parameters.length) {
      this.fail(
        "LOTS2005",
        `${name} expects ${parameters.length} arguments, got ${node.arguments.length}`,
        node,
      );
    }
    return node.arguments.map((argument, index) => {
      const expected = parameters[index];
      if (!expected) this.internal("call parameter missing", node);
      const value = this.lowerExpression(argument);
      this.requireCompatible(expected, value.type, argument);
      return value;
    });
  }

  private lowerNew(node: ts.NewExpression): LoExpression {
    if (ts.isIdentifier(node.expression) && node.expression.text === "Error") {
      if (
        !node.arguments ||
        node.arguments.length !== 1 ||
        !node.arguments[0]
      ) {
        this.fail("LOTS1028", "new Error requires one string argument", node);
      }
      const message = this.lowerExpression(node.arguments[0]);
      this.requireKind(
        message.type,
        "string",
        node.arguments[0],
        "Error message",
      );
      return {
        kind: "new-error",
        message,
        type: VALUE_TYPE,
        span: sourceSpan(this.source, node),
      };
    }
    return this.fail(
      "LOTS1020",
      "constructors and classes are not supported",
      node,
    );
  }

  private lowerUpdate(
    operand: ts.Expression,
    token: ts.SyntaxKind,
    prefix: boolean,
    whole: ts.Node,
  ): LoExpression {
    if (!ts.isIdentifier(operand)) {
      this.fail(
        "LOTS1007",
        "increment and decrement targets must be variables",
        operand,
      );
    }
    const target = this.resolveTarget(operand);
    if ("mutable" in target.symbol && !target.symbol.mutable) {
      this.fail(
        "LOTS2003",
        `cannot update const '${target.symbol.name}'`,
        operand,
      );
    }
    this.requireKind(
      target.symbol.type,
      "number",
      operand,
      "increment or decrement",
    );
    if (
      token !== ts.SyntaxKind.PlusPlusToken &&
      token !== ts.SyntaxKind.MinusMinusToken
    ) {
      this.fail("LOTS1007", "unsupported update operator", whole);
    }
    return {
      kind: "update",
      operator: token === ts.SyntaxKind.PlusPlusToken ? "++" : "--",
      prefix,
      target,
      type: NUMBER_TYPE,
      span: sourceSpan(this.source, whole),
    };
  }

  private closureExpression(fn: LoFunction, node: ts.Node): LoExpression {
    const type: LoFunctionType = {
      kind: "function",
      parameters: fn.parameters.map((parameter) => parameter.type),
      returnType: fn.returnType,
    };
    return {
      kind: "closure",
      functionId: fn.id,
      cName: fn.cName,
      captures: fn.captures,
      type,
      span: sourceSpan(this.source, node),
    };
  }

  private targetFor(symbol: ts.Symbol, value: LoValueSymbol): LoTarget {
    const access: LoAccess =
      this.currentInfo && this.currentInfo.captureSymbols.includes(symbol)
        ? {
            kind: "capture",
            index: this.currentInfo.captureSymbols.indexOf(symbol),
          }
        : { kind: "local" };
    return { symbol: value, access };
  }

  private resolveTarget(node: ts.Identifier): LoTarget {
    const symbol = this.symbolAt(node);
    const value = this.values.get(symbol);
    if (!value)
      this.fail(
        "LOTS2004",
        `identifier is not a supported variable: ${node.text}`,
        node,
      );
    return this.targetFor(symbol, value);
  }

  private functionType(node: FunctionNode): LoFunctionType {
    const signature = this.checker.getSignatureFromDeclaration(node);
    if (!signature)
      return this.internal("function type resolution failed", node);
    return {
      kind: "function",
      parameters: node.parameters.map((parameter) =>
        this.mapType(
          this.checker.getTypeAtLocation(parameter),
          parameter,
          false,
        ),
      ),
      returnType: this.mapType(
        this.checker.getReturnTypeOfSignature(signature),
        node,
        true,
      ),
    };
  }

  private mapType(type: ts.Type, node: ts.Node, allowVoid: boolean): LoType {
    const cached = this.typeCache.get(type);
    if (cached) return cached;
    const flags = type.flags;
    if ((flags & ts.TypeFlags.Any) !== 0)
      this.fail("LOTS2001", "any is not supported", node);
    if ((flags & ts.TypeFlags.Unknown) !== 0)
      this.fail("LOTS2001", "unknown is not supported", node);
    if ((flags & ts.TypeFlags.NumberLike) !== 0) return NUMBER_TYPE;
    if ((flags & ts.TypeFlags.BooleanLike) !== 0) return BOOLEAN_TYPE;
    if ((flags & ts.TypeFlags.StringLike) !== 0) return STRING_TYPE;
    if ((flags & ts.TypeFlags.Null) !== 0) return NULL_TYPE;
    if ((flags & ts.TypeFlags.Undefined) !== 0) return { kind: "undefined" };
    if ((flags & ts.TypeFlags.Never) !== 0) return { kind: "never" };
    if (allowVoid && (flags & ts.TypeFlags.Void) !== 0) return VOID_TYPE;
    if (type.isUnion()) {
      const nonNull = type.types.filter(
        (member) =>
          (member.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) === 0,
      );
      const hasNull = nonNull.length !== type.types.length;
      if (hasNull && nonNull.length === 1 && nonNull[0]) {
        const base = this.mapType(nonNull[0], node, allowVoid);
        if (base.kind === "object") return { ...base, nullable: true };
      }
      this.fail(
        "LOTS2001",
        `unsupported union type: ${this.checker.typeToString(type)}`,
        node,
      );
    }
    if (this.checker.isArrayType(type)) {
      const element = this.checker.getTypeArguments(
        type as ts.TypeReference,
      )[0];
      if (!element)
        this.fail("LOTS2001", "array element type could not be resolved", node);
      const result: LoType = {
        kind: "array",
        elementType: this.mapType(element, node, false),
      };
      this.typeCache.set(type, result);
      return result;
    }
    const signatures = type.getCallSignatures();
    if (signatures.length > 0) {
      if (signatures.length !== 1)
        this.fail("LOTS1010", "function overloads are not supported", node);
      const signature = signatures[0];
      if (!signature) this.internal("call signature missing", node);
      const parameters = signature.getParameters().map((parameter) => {
        const declaration =
          parameter.valueDeclaration ?? parameter.declarations?.[0] ?? node;
        return this.mapType(
          this.checker.getTypeOfSymbolAtLocation(parameter, declaration),
          declaration,
          false,
        );
      });
      const result: LoFunctionType = {
        kind: "function",
        parameters,
        returnType: this.mapType(
          this.checker.getReturnTypeOfSignature(signature),
          node,
          true,
        ),
      };
      this.typeCache.set(type, result);
      return result;
    }
    if ((flags & ts.TypeFlags.Object) !== 0)
      return this.mapObjectType(type, node);
    return this.fail(
      "LOTS2001",
      `unsupported type: ${this.checker.typeToString(type)}`,
      node,
    );
  }

  private mapObjectType(type: ts.Type, node: ts.Node): LoObjectType {
    const properties = this.checker.getPropertiesOfType(type);
    const key = properties
      .map((property) => {
        const declaration =
          property.valueDeclaration ?? property.declarations?.[0] ?? node;
        return `${property.getName()}:${this.checker.typeToString(this.checker.getTypeOfSymbolAtLocation(property, declaration))}`;
      })
      .join(";");
    const existing = this.shapesByKey.get(key);
    if (existing) {
      this.typeCache.set(type, existing);
      return existing;
    }
    const ordinal = this.nextShapeId++;
    const result: LoObjectType = {
      kind: "object",
      shapeId: `shape_${ordinal}`,
    };
    this.typeCache.set(type, result);
    this.shapesByKey.set(key, result);
    const shape: LoShape = {
      id: result.shapeId,
      cName: `lots_shape_${ordinal}`,
      properties: [],
    };
    this.shapes.push(shape);
    shape.properties = properties.map((property, slot) => {
      const declaration =
        property.valueDeclaration ?? property.declarations?.[0] ?? node;
      return {
        name: property.getName(),
        type: this.mapType(
          this.checker.getTypeOfSymbolAtLocation(property, declaration),
          declaration,
          false,
        ),
        slot,
      };
    });
    return result;
  }

  private shape(id: string, node: ts.Node): LoShape {
    const result = this.shapes.find((shape) => shape.id === id);
    if (!result)
      return this.fail("LOTS2006", `invalid runtime shape: ${id}`, node);
    return result;
  }

  private objectProperty(type: LoType, name: string, node: ts.Node) {
    if (type.kind !== "object") {
      if (type.kind === "array")
        this.fail("LOTS1027", `unsupported array property: ${name}`, node);
      this.fail("LOTS1023", "dynamic property access is not supported", node);
    }
    const property = this.shape(type.shapeId, node).properties.find(
      (candidate) => candidate.name === name,
    );
    if (!property)
      return this.fail(
        "LOTS2006",
        `property '${name}' is not present in the fixed object shape`,
        node,
      );
    return property;
  }

  private requireKind(
    type: LoType,
    kind: LoType["kind"],
    node: ts.Node,
    context: string,
  ): void {
    if (type.kind !== kind)
      this.fail(
        "LOTS2001",
        `${context} requires ${kind}, got ${type.kind}`,
        node,
      );
  }

  private requireCompatible(
    expected: LoType,
    actual: LoType,
    node: ts.Node,
  ): void {
    if (!sameType(expected, actual)) {
      this.fail(
        "LOTS2001",
        `type mismatch: expected ${typeName(expected)}, got ${typeName(actual)}`,
        node,
      );
    }
  }

  private isConsoleLog(node: ts.CallExpression): boolean {
    return (
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "console" &&
      node.expression.name.text === "log"
    );
  }

  private symbolAt(node: ts.Node): ts.Symbol {
    const symbol = this.checker.getSymbolAtLocation(node);
    if (!symbol)
      return this.internal("TypeScript symbol resolution failed", node);
    return symbol;
  }

  private fail(
    code: LotsDiagnostic["code"],
    message: string,
    node: ts.Node,
  ): never {
    const span = sourceSpan(this.source, node);
    const excerpt = this.source.text.split(/\r?\n/u)[span.line - 1] ?? "";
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

  private internal(message: string, node: ts.Node): never {
    return this.fail("LOTS9002", message, node);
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
