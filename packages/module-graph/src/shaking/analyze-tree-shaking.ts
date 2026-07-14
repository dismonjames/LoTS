import ts from "typescript";
import type { ExportLinker } from "../bindings/export-linker.js";
import type { ModuleGraph, ModuleNode, ShakingReport } from "../types.js";

export interface ShakingAnalysis {
  report: ShakingReport;
  removedOrigins: Set<string>;
}

export function analyzeTreeShaking(
  graph: ModuleGraph,
  sources: Map<string, ts.SourceFile>,
  linker: ExportLinker,
): ShakingAnalysis {
  const used = collectUsedOrigins(graph, sources, linker);
  const removedOrigins = new Set<string>();
  const retainedExports: string[] = [];
  const removedPureExports: string[] = [];
  let retainedSideEffectStatements = 0;
  for (const module of graph.modules) {
    const source = sources.get(module.id);
    if (!source) continue;
    for (const name of linker.names(module.id)) {
      const result = linker.resolve(module.id, name);
      if (result.kind !== "resolved" || result.origin.moduleId !== module.id)
        continue;
      const key = originKey(result.origin.moduleId, result.origin.localName);
      if (
        !used.has(key) &&
        isRemovableLiteral(source, result.origin.localName)
      ) {
        removedOrigins.add(key);
        removedPureExports.push(`${module.id}:${name}`);
      } else retainedExports.push(`${module.id}:${name}`);
    }
    retainedSideEffectStatements +=
      source.statements.filter(isEffectful).length;
  }
  return {
    removedOrigins,
    report: {
      retainedModules: graph.modules.map((module) => module.id),
      removedModules: [],
      retainedExports: retainedExports.sort(),
      removedPureExports: removedPureExports.sort(),
      retainedSideEffectStatements,
    },
  };
}

export function shakeSource(
  source: ts.SourceFile,
  moduleId: string,
  removedOrigins: ReadonlySet<string>,
): ts.SourceFile {
  return ts.factory.updateSourceFile(
    source,
    source.statements.filter((statement) => {
      if (!ts.isVariableStatement(statement)) return true;
      if (statement.declarationList.declarations.length !== 1) return true;
      const declaration = statement.declarationList.declarations[0];
      return !(
        declaration &&
        ts.isIdentifier(declaration.name) &&
        removedOrigins.has(originKey(moduleId, declaration.name.text))
      );
    }),
  );
}

function collectUsedOrigins(
  graph: ModuleGraph,
  sources: Map<string, ts.SourceFile>,
  linker: ExportLinker,
): Set<string> {
  const used = new Set<string>();
  for (const module of graph.modules) {
    const source = sources.get(module.id);
    if (!source) continue;
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || !statement.importClause)
        continue;
      const target = importTarget(module, statement);
      if (!target) continue;
      if (statement.importClause.name) mark(target, "default", used, linker);
      const bindings = statement.importClause.namedBindings;
      if (bindings && ts.isNamedImports(bindings))
        for (const element of bindings.elements)
          mark(
            target,
            element.propertyName?.text ?? element.name.text,
            used,
            linker,
          );
      if (bindings && ts.isNamespaceImport(bindings))
        for (const name of linker.names(target))
          mark(target, name, used, linker);
    }
  }
  return used;
}

function mark(
  moduleId: string,
  name: string,
  used: Set<string>,
  linker: ExportLinker,
): void {
  const result = linker.resolve(moduleId, name);
  if (result.kind === "resolved")
    used.add(originKey(result.origin.moduleId, result.origin.localName));
}

function importTarget(
  module: ModuleNode,
  statement: ts.ImportDeclaration,
): string | undefined {
  if (!ts.isStringLiteral(statement.moduleSpecifier)) return undefined;
  const specifier = statement.moduleSpecifier.text;
  return module.edges.find((edge) => edge.specifier === specifier)?.targetId;
}

function isRemovableLiteral(source: ts.SourceFile, name: string): boolean {
  let references = 0;
  const count = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === name) references++;
    ts.forEachChild(node, count);
  };
  count(source);
  if (references > 1) return false;
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    if (statement.declarationList.declarations.length !== 1) continue;
    const declaration = statement.declarationList.declarations[0];
    if (
      !declaration ||
      !ts.isIdentifier(declaration.name) ||
      declaration.name.text !== name
    )
      continue;
    const value = declaration.initializer;
    return Boolean(
      value &&
      (ts.isLiteralExpression(value) ||
        value.kind === ts.SyntaxKind.TrueKeyword ||
        value.kind === ts.SyntaxKind.FalseKeyword ||
        value.kind === ts.SyntaxKind.NullKeyword),
    );
  }
  return false;
}

function isEffectful(statement: ts.Statement): boolean {
  return (
    ts.isExpressionStatement(statement) ||
    ts.isThrowStatement(statement) ||
    ts.isTryStatement(statement) ||
    (ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.some(
        (declaration) =>
          declaration.initializer !== undefined &&
          !ts.isLiteralExpression(declaration.initializer),
      ))
  );
}

function originKey(moduleId: string, localName: string): string {
  return `${moduleId}\0${localName}`;
}
