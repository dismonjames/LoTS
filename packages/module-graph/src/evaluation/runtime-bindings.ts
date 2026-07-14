import ts from "typescript";
import { ExportLinker } from "../bindings/export-linker.js";
import type { ExportOrigin } from "../bindings/types.js";
import type { ModuleGraph } from "../types.js";

export function symbolFor(origin: {
  moduleId: string;
  localName: string;
}): string {
  return `lots_${origin.moduleId}_${origin.localName}`;
}

export function readerFor(origin: ExportOrigin): string {
  return `${symbolFor(origin)}_read`;
}

export function moduleRuntimePreamble(
  graph: ModuleGraph,
  linker: ExportLinker,
  removedOrigins: ReadonlySet<string>,
): string[] {
  const chunks = graph.modules.map(
    (module) => `let lots_${module.id}_state: number = 1; // instantiated`,
  );
  const origins = new Map<string, ExportOrigin>();
  for (const module of graph.modules)
    for (const name of linker.names(module.id)) {
      const result = linker.resolve(module.id, name);
      if (
        result.kind === "resolved" &&
        result.origin.kind !== "function" &&
        !removedOrigins.has(
          `${result.origin.moduleId}\0${result.origin.localName}`,
        )
      )
        origins.set(symbolFor(result.origin), result.origin);
    }
  for (const [symbol, origin] of [...origins.entries()].sort()) {
    chunks.push(`let ${symbol}_initialized: boolean = false;`);
    chunks.push(
      `function ${readerFor(origin)}(): ${origin.typeText ?? "any"} { if (!${symbol}_initialized) { throw new Error("Cannot access '${origin.localName}' before initialization"); } return ${symbol}; }`,
    );
  }
  return chunks;
}

export function addInitializationMarkers(
  source: ts.SourceFile,
  linker: ExportLinker,
  moduleId: string,
): ts.SourceFile {
  const symbols = new Set<string>();
  for (const name of linker.names(moduleId)) {
    const result = linker.resolve(moduleId, name);
    if (result.kind === "resolved" && result.origin.moduleId === moduleId)
      symbols.add(symbolFor(result.origin));
  }
  const statements: ts.Statement[] = [];
  for (const statement of source.statements) {
    statements.push(statement);
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (
        !ts.isIdentifier(declaration.name) ||
        !symbols.has(declaration.name.text)
      )
        continue;
      statements.push(
        ts.factory.createExpressionStatement(
          ts.factory.createBinaryExpression(
            ts.factory.createIdentifier(`${declaration.name.text}_initialized`),
            ts.SyntaxKind.EqualsToken,
            ts.factory.createTrue(),
          ),
        ),
      );
    }
  }
  return ts.factory.updateSourceFile(source, statements);
}
