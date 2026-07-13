import ts from "typescript";
import type { LotsDiagnostic } from "@lots/diagnostics";
import {
  BOOLEAN_TYPE,
  NUMBER_TYPE,
  VOID_TYPE,
  type LoAssignmentOperator,
  type LoBinaryOperator,
  type LoBlock,
  type LoExpression,
  type LoFunction,
  type LoParameter,
  type LoStatement,
  type LoType,
  type LoVariable,
} from "@lots/loir";
import { sourceSpan, type FrontendResult } from "./index.js";

class LoweringFailure extends Error {
  constructor(readonly diagnostic: LotsDiagnostic) {
    super(diagnostic.message);
  }
}

type ValueSymbol = LoVariable | LoParameter;

export class Lowerer {
  private nextFunctionId = 1;
  private nextValueId = 1;
  private readonly functions = new Map<ts.Symbol, LoFunction>();
  private readonly values = new Map<ts.Symbol, ValueSymbol>();

  constructor(
    private readonly checker: ts.TypeChecker,
    private readonly source: ts.SourceFile,
  ) {}

  lower(): FrontendResult {
    try {
      this.rejectModuleBoundary();
      this.declareFunctions();
      const functions: LoFunction[] = [];
      const entryStatements: LoStatement[] = [];
      for (const statement of this.source.statements) {
        if (ts.isFunctionDeclaration(statement))
          functions.push(this.lowerFunction(statement));
        else if (
          ts.isInterfaceDeclaration(statement) ||
          ts.isTypeAliasDeclaration(statement)
        )
          continue;
        else entryStatements.push(...this.lowerStatement(statement, true));
      }
      const span = sourceSpan(this.source, this.source);
      return {
        module: {
          functions,
          entry: { kind: "block", statements: entryStatements, span },
          span,
        },
        diagnostics: [],
      };
    } catch (error) {
      if (error instanceof LoweringFailure)
        return { diagnostics: [error.diagnostic] };
      throw error;
    }
  }

  private rejectModuleBoundary(): void {
    for (const statement of this.source.statements) {
      if (
        ts.isImportDeclaration(statement) ||
        ts.isImportEqualsDeclaration(statement) ||
        ts.isExportDeclaration(statement) ||
        ts.isExportAssignment(statement)
      ) {
        this.fail(
          "LOTS1002",
          "imports and exports are not supported in Milestone 0",
          statement,
        );
      }
      if (
        ts.canHaveModifiers(statement) &&
        ts
          .getModifiers(statement)
          ?.some(
            (modifier) =>
              modifier.kind === ts.SyntaxKind.ExportKeyword ||
              modifier.kind === ts.SyntaxKind.DefaultKeyword,
          )
      ) {
        this.fail(
          "LOTS1002",
          "exported declarations are not supported in Milestone 0",
          statement,
        );
      }
    }
  }

  private declareFunctions(): void {
    const names = new Set<string>();
    for (const statement of this.source.statements) {
      if (!ts.isFunctionDeclaration(statement)) continue;
      if (!statement.name || !statement.body)
        this.fail(
          "LOTS1010",
          "function overloads and ambient functions are not supported",
          statement,
        );
      if (names.has(statement.name.text))
        this.fail(
          "LOTS1010",
          `function overloading is not supported: ${statement.name.text}`,
          statement.name,
        );
      names.add(statement.name.text);
      const symbol = this.symbolAt(statement.name);
      const ordinal = this.nextFunctionId++;
      const returnType = this.functionReturnType(statement);
      const parameters = statement.parameters.map((parameter) => {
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
        const type = this.valueType(parameter);
        const valueOrdinal = this.nextValueId++;
        const result: LoParameter = {
          id: `param_${valueOrdinal}`,
          name: parameter.name.text,
          cName: `lots_param_${sanitizeIdentifier(parameter.name.text)}_${valueOrdinal}`,
          type,
          span: sourceSpan(this.source, parameter),
        };
        this.values.set(this.symbolAt(parameter.name), result);
        return result;
      });
      const fn: LoFunction = {
        id: `fn_${ordinal}`,
        name: statement.name.text,
        cName: `lots_fn_${sanitizeIdentifier(statement.name.text)}_${ordinal}`,
        parameters,
        returnType,
        body: {
          kind: "block",
          statements: [],
          span: sourceSpan(this.source, statement.body),
        },
        span: sourceSpan(this.source, statement),
      };
      this.functions.set(symbol, fn);
    }
  }

  private lowerFunction(node: ts.FunctionDeclaration): LoFunction {
    if (!node.name || !node.body)
      this.fail("LOTS1010", "function must have a name and body", node);
    if (node.asteriskToken)
      this.fail("LOTS1007", "generators are not supported", node.asteriskToken);
    if (
      node.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword,
      )
    )
      this.fail("LOTS1007", "async functions are not supported", node);
    const fn = this.functions.get(this.symbolAt(node.name));
    if (!fn)
      return this.internal("function declaration was not registered", node);
    fn.body = this.lowerBlock(node.body, false);
    return fn;
  }

  private lowerBlock(node: ts.Block, topLevel: boolean): LoBlock {
    const statements: LoStatement[] = [];
    for (const statement of node.statements)
      statements.push(...this.lowerStatement(statement, topLevel));
    return { kind: "block", statements, span: sourceSpan(this.source, node) };
  }

  private lowerStatement(node: ts.Statement, topLevel: boolean): LoStatement[] {
    if (ts.isVariableStatement(node)) return this.lowerVariables(node);
    if (ts.isExpressionStatement(node))
      return [this.lowerExpressionStatement(node)];
    if (ts.isBlock(node)) return [this.lowerBlock(node, topLevel)];
    if (ts.isIfStatement(node)) {
      const condition = this.lowerExpression(node.expression);
      this.requireType(
        condition.type,
        "boolean",
        node.expression,
        "if condition",
      );
      const result: LoStatement = {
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
      this.requireType(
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
      const result: LoStatement = {
        kind: "return",
        span: sourceSpan(this.source, node),
      };
      if (node.expression) result.value = this.lowerExpression(node.expression);
      return [result];
    }
    if (ts.isFunctionDeclaration(node))
      this.fail(
        "LOTS1007",
        "nested functions and closures are not supported",
        node,
      );
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
      return [];
    return this.fail(
      "LOTS1007",
      `unsupported syntax: ${syntaxName(node.kind)}`,
      node,
    );
  }

  private lowerVariables(node: ts.VariableStatement): LoStatement[] {
    if (
      (node.declarationList.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) ===
      0
    )
      this.fail("LOTS1007", "var is not supported; use let or const", node);
    const mutable = (node.declarationList.flags & ts.NodeFlags.Const) === 0;
    return node.declarationList.declarations.map((declaration) => {
      if (!ts.isIdentifier(declaration.name))
        this.fail(
          "LOTS1007",
          "destructuring declarations are not supported",
          declaration.name,
        );
      if (!declaration.initializer)
        this.fail(
          "LOTS2002",
          "variables require an initializer in Milestone 0",
          declaration,
        );
      const type = this.valueType(declaration);
      const initializer = this.lowerExpression(declaration.initializer);
      this.requireSameType(type, initializer.type, declaration.initializer);
      const ordinal = this.nextValueId++;
      const variable: LoVariable = {
        id: `local_${ordinal}`,
        name: declaration.name.text,
        cName: `lots_local_${sanitizeIdentifier(declaration.name.text)}_${ordinal}`,
        type,
        mutable,
        span: sourceSpan(this.source, declaration),
      };
      this.values.set(this.symbolAt(declaration.name), variable);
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
    if (ts.isCallExpression(expression) && this.isConsoleLog(expression))
      return this.lowerConsoleLog(expression);
    if (
      ts.isBinaryExpression(expression) &&
      isAssignmentToken(expression.operatorToken.kind)
    ) {
      if (!ts.isIdentifier(expression.left))
        this.fail(
          "LOTS1007",
          "assignment targets must be variables",
          expression.left,
        );
      const target = this.resolveValue(expression.left);
      if ("mutable" in target && !target.mutable)
        this.fail(
          "LOTS2003",
          `cannot assign to const '${target.name}'`,
          expression.left,
        );
      const value = this.lowerExpression(expression.right);
      this.requireSameType(target.type, value.type, expression.right);
      if (expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken)
        this.requireType(
          target.type,
          "number",
          expression.left,
          "compound assignment",
        );
      return {
        kind: "assignment",
        target,
        operator: assignmentOperator(expression.operatorToken.kind),
        value,
        span: sourceSpan(this.source, node),
      };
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
        if (node.initializer.declarations.length !== 1)
          this.fail(
            "LOTS1007",
            "for loops support one initializer declaration",
            node.initializer,
          );
        const fake = ts.factory.createVariableStatement(
          undefined,
          node.initializer,
        );
        ts.setTextRange(fake, node.initializer);
        const loweredInitializer = this.lowerVariables(fake)[0];
        if (!loweredInitializer)
          return this.internal(
            "for initializer was not lowered",
            node.initializer,
          );
        initializer = loweredInitializer;
      } else {
        const fake = ts.factory.createExpressionStatement(node.initializer);
        ts.setTextRange(fake, node.initializer);
        initializer = this.lowerExpressionStatement(fake);
      }
    }
    if (node.condition) {
      condition = this.lowerExpression(node.condition);
      this.requireType(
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
    const body = this.asBlock(node.statement, topLevel);
    return {
      kind: "for",
      ...(initializer ? { initializer } : {}),
      ...(condition ? { condition } : {}),
      ...(incrementor ? { incrementor } : {}),
      body,
      span: sourceSpan(this.source, node),
    };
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
    if (node.arguments.length !== 1)
      this.fail("LOTS1008", "console.log requires exactly one argument", node);
    const argument = node.arguments[0];
    if (!argument) return this.internal("console.log argument missing", node);
    if (ts.isStringLiteral(argument)) {
      return {
        kind: "console-log",
        value: {
          kind: "string",
          value: argument.text,
          span: sourceSpan(this.source, argument),
        },
        span: sourceSpan(this.source, node),
      };
    }
    const value = this.lowerExpression(argument);
    if (value.type.kind !== "number" && value.type.kind !== "boolean")
      this.fail(
        "LOTS1008",
        "console.log supports numbers, booleans, and direct string literals",
        argument,
      );
    return { kind: "console-log", value, span: sourceSpan(this.source, node) };
  }

  private lowerExpression(node: ts.Expression): LoExpression {
    if (ts.isParenthesizedExpression(node))
      return this.lowerExpression(node.expression);
    if (ts.isNumericLiteral(node))
      return {
        kind: "number",
        value: Number(node.text),
        type: NUMBER_TYPE,
        span: sourceSpan(this.source, node),
      };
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
    if (ts.isIdentifier(node)) {
      const target = this.resolveValue(node);
      return {
        kind: "reference",
        target,
        type: target.type,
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
          `unsupported unary operator: ${ts.tokenToString(node.operator) ?? syntaxName(node.operator)}`,
          node,
        ),
      );
      const operand = this.lowerExpression(node.operand);
      this.requireType(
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
    if (ts.isPostfixUnaryExpression(node))
      return this.lowerUpdate(node.operand, node.operator, false, node);
    if (ts.isBinaryExpression(node)) {
      if (isAssignmentToken(node.operatorToken.kind))
        this.fail(
          "LOTS1007",
          "assignments are only supported as standalone statements",
          node,
        );
      const operator = binaryOperator(node.operatorToken.kind, node);
      const left = this.lowerExpression(node.left);
      const right = this.lowerExpression(node.right);
      const comparison = ["===", "!==", "<", "<=", ">", ">="].includes(
        operator,
      );
      const logical = operator === "&&" || operator === "||";
      if (logical) {
        this.requireType(left.type, "boolean", node.left, "logical expression");
        this.requireType(
          right.type,
          "boolean",
          node.right,
          "logical expression",
        );
      } else if (operator === "===" || operator === "!==") {
        this.requireSameType(left.type, right.type, node);
      } else {
        this.requireType(left.type, "number", node.left, "numeric expression");
        this.requireType(
          right.type,
          "number",
          node.right,
          "numeric expression",
        );
      }
      return {
        kind: "binary",
        operator,
        left,
        right,
        type: comparison || logical ? BOOLEAN_TYPE : NUMBER_TYPE,
        span: sourceSpan(this.source, node),
      };
    }
    if (ts.isCallExpression(node)) {
      if (this.isConsoleLog(node))
        this.fail(
          "LOTS1008",
          "console.log is only supported as a standalone statement",
          node,
        );
      if (!ts.isIdentifier(node.expression))
        this.fail(
          "LOTS1007",
          "only direct calls to declared functions are supported",
          node.expression,
        );
      const fn = this.functions.get(this.symbolAt(node.expression));
      if (!fn)
        this.fail(
          "LOTS2004",
          `unknown or unsupported function: ${node.expression.text}`,
          node.expression,
        );
      if (node.arguments.length !== fn.parameters.length)
        this.fail(
          "LOTS2005",
          `function '${fn.name}' expects ${fn.parameters.length} arguments, got ${node.arguments.length}`,
          node,
        );
      const args = node.arguments.map((argument, index) => {
        const value = this.lowerExpression(argument);
        const parameter = fn.parameters[index];
        if (!parameter)
          return this.internal("function parameter missing", node);
        this.requireSameType(parameter.type, value.type, argument);
        return value;
      });
      return {
        kind: "call",
        functionId: fn.id,
        cName: fn.cName,
        arguments: args,
        type: fn.returnType,
        span: sourceSpan(this.source, node),
      };
    }
    if (ts.isStringLiteral(node))
      this.fail(
        "LOTS1009",
        "strings are only supported as direct console.log arguments",
        node,
      );
    return this.fail(
      "LOTS1007",
      `unsupported expression: ${syntaxName(node.kind)}`,
      node,
    );
  }

  private lowerUpdate(
    operand: ts.Expression,
    token: ts.SyntaxKind,
    prefix: boolean,
    whole: ts.Node,
  ): LoExpression {
    if (!ts.isIdentifier(operand))
      this.fail(
        "LOTS1007",
        "increment and decrement targets must be variables",
        operand,
      );
    const target = this.resolveValue(operand);
    if ("mutable" in target && !target.mutable)
      this.fail("LOTS2003", `cannot update const '${target.name}'`, operand);
    this.requireType(target.type, "number", operand, "increment or decrement");
    if (
      token !== ts.SyntaxKind.PlusPlusToken &&
      token !== ts.SyntaxKind.MinusMinusToken
    )
      this.fail("LOTS1007", "unsupported postfix operator", whole);
    return {
      kind: "update",
      operator: token === ts.SyntaxKind.PlusPlusToken ? "++" : "--",
      prefix,
      target,
      type: NUMBER_TYPE,
      span: sourceSpan(this.source, whole),
    };
  }

  private isConsoleLog(node: ts.CallExpression): boolean {
    return (
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "console" &&
      node.expression.name.text === "log"
    );
  }

  private functionReturnType(node: ts.FunctionDeclaration): LoType {
    const signature = this.checker.getSignatureFromDeclaration(node);
    if (!signature)
      return this.internal("function has no TypeScript signature", node);
    return this.mapType(
      this.checker.getReturnTypeOfSignature(signature),
      node,
      true,
    );
  }

  private valueType(node: ts.Node): Exclude<LoType, { kind: "void" }> {
    const type = this.mapType(
      this.checker.getTypeAtLocation(node),
      node,
      false,
    );
    if (type.kind === "void")
      return this.fail(
        "LOTS2001",
        "void is not a variable or parameter type",
        node,
      );
    return type;
  }

  private mapType(type: ts.Type, node: ts.Node, allowVoid: boolean): LoType {
    const flags = type.flags;
    if ((flags & ts.TypeFlags.Any) !== 0)
      this.fail("LOTS2001", "any is not supported", node);
    if ((flags & ts.TypeFlags.Unknown) !== 0)
      this.fail("LOTS2001", "unknown is not supported", node);
    if ((flags & ts.TypeFlags.NumberLike) !== 0) return NUMBER_TYPE;
    if ((flags & ts.TypeFlags.BooleanLike) !== 0) return BOOLEAN_TYPE;
    if (allowVoid && (flags & ts.TypeFlags.Void) !== 0) return VOID_TYPE;
    return this.fail(
      "LOTS2001",
      `unsupported type: ${this.checker.typeToString(type)}`,
      node,
    );
  }

  private resolveValue(node: ts.Identifier): ValueSymbol {
    const result = this.values.get(this.symbolAt(node));
    if (!result)
      return this.fail(
        "LOTS2004",
        `identifier is not a supported variable: ${node.text}`,
        node,
      );
    return result;
  }

  private symbolAt(node: ts.Node): ts.Symbol {
    const symbol = this.checker.getSymbolAtLocation(node);
    if (!symbol)
      return this.internal("TypeScript symbol resolution failed", node);
    return symbol;
  }

  private requireType(
    type: LoType,
    expected: LoType["kind"],
    node: ts.Node,
    context: string,
  ): void {
    if (type.kind !== expected)
      this.fail(
        "LOTS2001",
        `${context} requires ${expected}, got ${type.kind}`,
        node,
      );
  }

  private requireSameType(
    expected: LoType,
    actual: LoType,
    node: ts.Node,
  ): void {
    if (expected.kind !== actual.kind)
      this.fail(
        "LOTS2001",
        `type mismatch: expected ${expected.kind}, got ${actual.kind}`,
        node,
      );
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

function binaryOperator(kind: ts.SyntaxKind, node: ts.Node): LoBinaryOperator {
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
    throw new LoweringFailure({
      code: "LOTS1007",
      message: `unsupported binary operator: ${ts.tokenToString(kind) ?? syntaxName(kind)}`,
      location: { ...sourceSpan(node.getSourceFile(), node) },
    });
  return value;
}
