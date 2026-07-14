import ts from "typescript";
import type { LotsDiagnostic } from "@lots/diagnostics";
import { sourceSpan } from "./source-span.js";

function diagnostic(
  source: ts.SourceFile,
  code: LotsDiagnostic["code"],
  message: string,
  node: ts.Node,
): LotsDiagnostic {
  const span = sourceSpan(source, node);
  return {
    code,
    message,
    location: {
      filePath: span.filePath,
      line: span.line,
      column: span.column,
      length: Math.max(1, span.length),
      excerpt: source.text.split(/\r?\n/u)[span.line - 1] ?? "",
    },
  };
}

export function findModuleBoundaryDiagnostic(
  source: ts.SourceFile,
): LotsDiagnostic | undefined {
  for (const statement of source.statements) {
    const found =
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
          ));
    if (found)
      return diagnostic(
        source,
        "LOTS1002",
        "imports and exports require module-graph lowering",
        statement,
      );
  }
  return undefined;
}

export function findUnsupportedDiagnostic(
  source: ts.SourceFile,
): LotsDiagnostic | undefined {
  let result: LotsDiagnostic | undefined;
  const report = (
    code: LotsDiagnostic["code"],
    message: string,
    node: ts.Node,
  ): void => {
    result ??= diagnostic(source, code, message, node);
  };
  const visit = (node: ts.Node): void => {
    if (result) return;
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node))
      report("LOTS1020", "classes are not supported", node);
    else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "eval"
    )
      report(
        "LOTS1040",
        "eval requires an interpreter and is not supported",
        node,
      );
    else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Symbol"
    )
      report(
        "LOTS1032",
        "symbol values and property keys are not supported",
        node,
      );
    else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Proxy"
    )
      report("LOTS1037", "Proxy is not supported", node);
    else if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Function"
    )
      report(
        "LOTS1041",
        "new Function requires source evaluation and is not supported",
        node,
      );
    else if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Proxy"
    )
      report("LOTS1037", "Proxy is not supported", node);
    else if (isUnsupportedObjectIntrinsic(node))
      report(
        "LOTS1036",
        "prototype and property descriptor operations are not supported",
        node,
      );
    else if (
      ts.isBinaryExpression(node) &&
      [
        ts.SyntaxKind.EqualsEqualsToken,
        ts.SyntaxKind.ExclamationEqualsToken,
      ].includes(node.operatorToken.kind)
    )
      report(
        "LOTS1030",
        "loose equality is not supported; use === or !==",
        node,
      );
    else if (ts.isBinaryExpression(node) && isBitwise(node.operatorToken.kind))
      report("LOTS1031", "bitwise operators are not supported", node);
    else if (ts.isComputedPropertyName(node))
      report("LOTS1024", "computed object properties are not supported", node);
    else if (ts.isSpreadAssignment(node))
      report("LOTS1025", "object spread is not supported", node);
    else if (
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node)
    )
      report(
        "LOTS1026",
        "object method and accessor syntax is not supported",
        node,
      );
    else if (node.kind === ts.SyntaxKind.ThisKeyword)
      report("LOTS1014", "lexical this is not supported", node);
    else if (ts.isIdentifier(node) && node.text === "arguments")
      report("LOTS1015", "arguments is not supported", node);
    else if (
      ts.canHaveModifiers(node) &&
      ts
        .getModifiers(node)
        ?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)
    )
      report("LOTS1017", "async functions are not supported", node);
    if (!result) ts.forEachChild(node, visit);
  };
  visit(source);
  return result;
}

function isUnsupportedObjectIntrinsic(node: ts.Node): boolean {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === "Object" &&
    ["setPrototypeOf", "defineProperty"].includes(node.expression.name.text)
  );
}

function isBitwise(kind: ts.SyntaxKind): boolean {
  return [
    ts.SyntaxKind.AmpersandToken,
    ts.SyntaxKind.BarToken,
    ts.SyntaxKind.CaretToken,
    ts.SyntaxKind.LessThanLessThanToken,
    ts.SyntaxKind.GreaterThanGreaterThanToken,
    ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
  ].includes(kind);
}
