import ts from "typescript";
import type { ModuleNode } from "../types.js";
import type { ModuleExports } from "./types.js";

export function collectModuleExports(
  module: ModuleNode,
  source: ts.SourceFile,
): ModuleExports {
  const result: ModuleExports = {
    local: new Map(),
    named: [],
    stars: [],
  };
  for (const statement of source.statements) {
    collectDeclaration(module.id, statement, result);
    if (ts.isExportAssignment(statement))
      result.local.set("default", {
        moduleId: module.id,
        localName: "default",
        kind: "value",
        typeText: inferExpressionType(statement.expression, source),
      });
    if (!ts.isExportDeclaration(statement) || isTypeOnly(statement)) continue;
    const targetId = targetFor(module, statement);
    if (!statement.exportClause) {
      if (targetId) result.stars.push(targetId);
      continue;
    }
    if (!ts.isNamedExports(statement.exportClause)) continue;
    for (const element of statement.exportClause.elements) {
      const exportedName = element.name.text;
      const importedName = element.propertyName?.text ?? exportedName;
      if (targetId) result.named.push({ exportedName, importedName, targetId });
      else
        result.local.set(exportedName, {
          moduleId: module.id,
          localName: importedName,
          ...findLocal(source, importedName),
        });
    }
  }
  return result;
}

function collectDeclaration(
  moduleId: string,
  statement: ts.Statement,
  result: ModuleExports,
): void {
  if (!hasModifier(statement, ts.SyntaxKind.ExportKeyword)) return;
  const isDefault = hasModifier(statement, ts.SyntaxKind.DefaultKeyword);
  if (ts.isFunctionDeclaration(statement) && statement.name) {
    result.local.set(isDefault ? "default" : statement.name.text, {
      moduleId,
      localName: statement.name.text,
      kind: "function",
      mutable: false,
    });
  }
  if (ts.isVariableStatement(statement))
    for (const declaration of statement.declarationList.declarations)
      if (ts.isIdentifier(declaration.name))
        result.local.set(declaration.name.text, {
          moduleId,
          localName: declaration.name.text,
          kind: "variable",
          typeText: declarationType(declaration, statement.getSourceFile()),
          mutable: (statement.declarationList.flags & ts.NodeFlags.Const) === 0,
        });
}

function targetFor(
  module: ModuleNode,
  statement: ts.ExportDeclaration,
): string | undefined {
  if (
    !statement.moduleSpecifier ||
    !ts.isStringLiteral(statement.moduleSpecifier)
  )
    return undefined;
  const specifier = statement.moduleSpecifier.text;
  return module.edges.find(
    (edge) => edge.specifier === specifier && !edge.typeOnly,
  )?.targetId;
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return (
    ts.canHaveModifiers(node) &&
    Boolean(ts.getModifiers(node)?.some((modifier) => modifier.kind === kind))
  );
}

function isTypeOnly(statement: ts.ExportDeclaration): boolean {
  return statement.isTypeOnly;
}

function findLocal(
  source: ts.SourceFile,
  name: string,
): Pick<import("./types.js").ExportOrigin, "kind" | "typeText" | "mutable"> {
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name)
      return { kind: "function", mutable: false };
    if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations)
        if (ts.isIdentifier(declaration.name) && declaration.name.text === name)
          return {
            kind: "variable",
            typeText: declarationType(declaration, source),
            mutable:
              (statement.declarationList.flags & ts.NodeFlags.Const) === 0,
          };
  }
  return { kind: "value", typeText: "any", mutable: false };
}

function declarationType(
  declaration: ts.VariableDeclaration,
  source: ts.SourceFile,
): string {
  return (
    declaration.type?.getText(source) ??
    (declaration.initializer
      ? inferExpressionType(declaration.initializer, source)
      : "any")
  );
}

function inferExpressionType(
  expression: ts.Expression,
  source: ts.SourceFile,
): string {
  if (ts.isNumericLiteral(expression)) return "number";
  if (
    ts.isStringLiteral(expression) ||
    ts.isNoSubstitutionTemplateLiteral(expression)
  )
    return "string";
  if (
    expression.kind === ts.SyntaxKind.TrueKeyword ||
    expression.kind === ts.SyntaxKind.FalseKeyword
  )
    return "boolean";
  if (ts.isArrayLiteralExpression(expression)) return "any[]";
  if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression))
    return expression.getText(source).startsWith("async") ? "any" : "any";
  return "any";
}
