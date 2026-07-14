import { dirname, relative } from "node:path";
import ts from "typescript";
import { ExportLinker } from "./bindings/export-linker.js";
import type { ExportOrigin } from "./bindings/types.js";
import {
  addInitializationMarkers,
  moduleRuntimePreamble,
  readerFor,
  symbolFor,
} from "./evaluation/runtime-bindings.js";
import { annotateJavaScriptFunction } from "./transform/javascript-types.js";
import {
  shakeSource,
  type ShakingAnalysis,
} from "./shaking/analyze-tree-shaking.js";
import type { ModuleGraph } from "./types.js";

export function bundleModuleGraph(
  graph: ModuleGraph,
  sources: Map<string, ts.SourceFile>,
  linker: ExportLinker,
  diagnostics: string[],
  shaking: ShakingAnalysis,
): string {
  const byId = new Map(graph.modules.map((node) => [node.id, node]));
  const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
  const chunks: string[] = moduleRuntimePreamble(
    graph,
    linker,
    shaking.removedOrigins,
  );
  for (const id of graph.evaluationOrder) {
    const originalSource = sources.get(id);
    const node = byId.get(id);
    if (!originalSource || !node) continue;
    const source = shakeSource(originalSource, id, shaking.removedOrigins);
    const prefix = `lots_${id}_`;
    const sourceIsJavaScript = /\.m?js$/u.test(node.path);
    const replacements = new Map<string, string>();
    const importedOrigins = new Map<string, ExportOrigin>();
    const namespaces = new Map<string, string>();
    for (const statement of source.statements) {
      const names = new Set<string>();
      collectTopLevelNames(statement, names);
      for (const name of names) replacements.set(name, `${prefix}${name}`);
      if (ts.isImportDeclaration(statement) && statement.importClause) {
        const edge = node.edges.find(
          (candidate) =>
            candidate.specifier ===
            (statement.moduleSpecifier as ts.StringLiteral).text,
        );
        if (!edge) continue;
        if (statement.importClause.name) {
          linkImport(
            replacements,
            importedOrigins,
            diagnostics,
            statement.importClause.name.text,
            "default",
            edge.targetId,
            linker,
          );
        }
        const bindings = statement.importClause.namedBindings;
        if (bindings && ts.isNamedImports(bindings))
          for (const element of bindings.elements) {
            linkImport(
              replacements,
              importedOrigins,
              diagnostics,
              element.name.text,
              element.propertyName?.text ?? element.name.text,
              edge.targetId,
              linker,
            );
          }
        if (bindings && ts.isNamespaceImport(bindings))
          namespaces.set(bindings.name.text, edge.targetId);
      }
    }
    const transformed = ts.transform(
      source,
      [
        (context) => (root) => {
          const visit: ts.Visitor = (current): ts.VisitResult<ts.Node> => {
            if (
              ts.isImportDeclaration(current) ||
              ts.isExportDeclaration(current)
            )
              return ts.factory.createNotEmittedStatement(current);
            if (ts.isExportAssignment(current)) {
              return ts.factory.createVariableStatement(
                undefined,
                ts.factory.createVariableDeclarationList(
                  [
                    ts.factory.createVariableDeclaration(
                      `${prefix}default`,
                      undefined,
                      undefined,
                      ts.visitNode(current.expression, visit) as ts.Expression,
                    ),
                  ],
                  ts.NodeFlags.Const,
                ),
              );
            }
            if (
              ts.isElementAccessExpression(current) &&
              ts.isIdentifier(current.expression) &&
              namespaces.has(current.expression.text)
            )
              diagnostics.push(
                `dynamic namespace access is not supported: ${current.expression.text}`,
              );
            if (
              ts.isBinaryExpression(current) &&
              ts.isPropertyAccessExpression(current.left) &&
              ts.isIdentifier(current.left.expression) &&
              namespaces.has(current.left.expression.text) &&
              current.operatorToken.kind === ts.SyntaxKind.EqualsToken
            )
              diagnostics.push(
                `module namespace bindings are read-only: ${current.left.name.text}`,
              );
            if (
              ts.isDeleteExpression(current) &&
              ts.isPropertyAccessExpression(current.expression) &&
              ts.isIdentifier(current.expression.expression) &&
              namespaces.has(current.expression.expression.text)
            )
              diagnostics.push(
                `module namespace bindings cannot be deleted: ${current.expression.name.text}`,
              );
            if (
              ts.isPropertyAccessExpression(current) &&
              ts.isIdentifier(current.expression)
            ) {
              const namespace = namespaces.get(current.expression.text);
              if (namespace) {
                const target = linker.resolve(namespace, current.name.text);
                if (target.kind === "resolved")
                  return target.origin.kind === "function"
                    ? ts.factory.createIdentifier(symbolFor(target.origin))
                    : ts.factory.createCallExpression(
                        ts.factory.createIdentifier(readerFor(target.origin)),
                        undefined,
                        [],
                      );
              }
            }
            if (ts.isIdentifier(current)) {
              const imported = importedOrigins.get(current.text);
              if (imported)
                return imported.kind === "function"
                  ? ts.factory.createIdentifier(symbolFor(imported))
                  : ts.factory.createCallExpression(
                      ts.factory.createIdentifier(readerFor(imported)),
                      undefined,
                      [],
                    );
              const replacement = replacements.get(current.text);
              if (replacement) return ts.factory.createIdentifier(replacement);
            }
            let visited = ts.visitEachChild(current, visit, context);
            visited = annotateJavaScriptFunction(visited, sourceIsJavaScript);
            if (ts.canHaveModifiers(visited)) {
              const modifiers = ts
                .getModifiers(visited)
                ?.filter(
                  (modifier) =>
                    modifier.kind !== ts.SyntaxKind.ExportKeyword &&
                    modifier.kind !== ts.SyntaxKind.DefaultKeyword,
                );
              if (ts.isFunctionDeclaration(visited))
                return ts.factory.updateFunctionDeclaration(
                  visited,
                  modifiers,
                  visited.asteriskToken,
                  visited.name,
                  visited.typeParameters,
                  visited.parameters,
                  visited.type,
                  visited.body,
                );
              if (ts.isVariableStatement(visited))
                return ts.factory.updateVariableStatement(
                  visited,
                  modifiers,
                  visited.declarationList,
                );
            }
            return visited;
          };
          return ts.visitEachChild(root, visit, context);
        },
      ],
      {},
    ).transformed[0] as ts.SourceFile;
    const initialized = addInitializationMarkers(transformed, linker, id);
    chunks.push(
      `// ${relative(dirname(graph.modules.find((item) => item.id === graph.entryId)?.path ?? node.path), node.path)}\nlots_${id}_state = 2;\n${printer.printFile(initialized)}\nlots_${id}_state = 3;`,
    );
  }
  return chunks.join("\n");
}

function collectTopLevelNames(
  statement: ts.Statement,
  names: Set<string>,
): void {
  if (ts.isFunctionDeclaration(statement) && statement.name)
    names.add(statement.name.text);
  if (ts.isVariableStatement(statement))
    for (const declaration of statement.declarationList.declarations)
      if (ts.isIdentifier(declaration.name)) names.add(declaration.name.text);
}
function linkImport(
  replacements: Map<string, string>,
  importedOrigins: Map<string, ExportOrigin>,
  diagnostics: string[],
  localName: string,
  importedName: string,
  targetId: string,
  linker: ExportLinker,
): void {
  const target = linker.resolve(targetId, importedName);
  if (target.kind === "resolved") {
    if (target.origin.kind === "function")
      replacements.set(localName, symbolFor(target.origin));
    else importedOrigins.set(localName, target.origin);
    return;
  }
  diagnostics.push(
    target.kind === "ambiguous"
      ? `imported name '${importedName}' is ambiguous`
      : `imported name '${importedName}' is not exported`,
  );
}
