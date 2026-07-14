import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { OfficialModuleResolver, compilerOptions } from "@lots/module-resolver";
import { collectModuleExports } from "./bindings/collect-module-exports.js";
import { ExportLinker } from "./bindings/export-linker.js";
import type { ModuleExports } from "./bindings/types.js";
import { bundleModuleGraph } from "./bundle-module-graph.js";
import { evaluationOrder, findComponents } from "./find-components.js";
import { analyzeTreeShaking } from "./shaking/analyze-tree-shaking.js";
import type { BundledProgram, ModuleGraph, ModuleNode } from "./types.js";

export function buildModuleGraph(entryPath: string): BundledProgram {
  const entry = resolve(entryPath);
  const resolver = new OfficialModuleResolver(compilerOptions(entry));
  const nodes = new Map<string, ModuleNode>();
  const sources = new Map<string, ts.SourceFile>();
  const diagnostics: string[] = [];
  const visit = (path: string): string => {
    const canonical = resolve(path);
    const existing = [...nodes.values()].find(
      (node) => node.path === canonical,
    );
    if (existing) return existing.id;
    const id = `module_${nodes.size + 1}`;
    const source = ts.createSourceFile(
      canonical,
      readFileSync(canonical, "utf8"),
      ts.ScriptTarget.ES2022,
      true,
      canonical.endsWith(".ts") || canonical.endsWith(".mts")
        ? ts.ScriptKind.TS
        : ts.ScriptKind.JS,
    );
    const node: ModuleNode = {
      id,
      path: canonical,
      edges: [],
      state: "uninstantiated",
      bindings: [],
    };
    nodes.set(id, node);
    sources.set(id, source);
    for (const statement of source.statements) {
      const specifier = moduleSpecifier(statement);
      if (!specifier || isTypeOnly(statement)) continue;
      const result = resolver.resolve(specifier, canonical);
      if (!result.resolvedPath) {
        diagnostics.push(result.diagnostic ?? `cannot resolve ${specifier}`);
        continue;
      }
      if (result.sourceKind === "declaration") continue;
      const targetId = visit(result.resolvedPath);
      node.edges.push({ specifier, targetId, typeOnly: false });
      const target = nodes.get(targetId);
      if (result.packageName && target)
        target.packageName ??= result.packageName;
    }
    return id;
  };
  const entryId = visit(entry);
  const partial = { entryId, modules: [...nodes.values()] };
  const graph: ModuleGraph = {
    ...partial,
    evaluationOrder: evaluationOrder(partial),
    components: findComponents(partial.modules),
  };
  const exportsByModule = new Map<string, ModuleExports>();
  for (const module of graph.modules) {
    const source = sources.get(module.id);
    if (source)
      exportsByModule.set(module.id, collectModuleExports(module, source));
  }
  for (const module of graph.modules) {
    const unique = new Map<
      string,
      import("./bindings/types.js").ExportOrigin
    >();
    for (const origin of exportsByModule.get(module.id)?.local.values() ?? [])
      unique.set(origin.localName, origin);
    module.bindings = [...unique.values()]
      .sort((left, right) => left.localName.localeCompare(right.localName))
      .map((origin, index) => ({
        id: `${module.id}_binding_${index + 1}`,
        localName: origin.localName,
        kind: origin.kind,
        mutable: origin.mutable ?? false,
        initialized: origin.kind === "function",
      }));
  }
  const linker = new ExportLinker(graph, exportsByModule);
  diagnostics.push(...linker.diagnostics());
  const shaking = analyzeTreeShaking(graph, sources, linker);
  graph.shaking = shaking.report;
  return {
    graph,
    source: bundleModuleGraph(graph, sources, linker, diagnostics, shaking),
    diagnostics,
  };
}

function moduleSpecifier(statement: ts.Statement): string | undefined {
  if (
    (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
    statement.moduleSpecifier &&
    ts.isStringLiteral(statement.moduleSpecifier)
  )
    return statement.moduleSpecifier.text;
  return undefined;
}

function isTypeOnly(statement: ts.Statement): boolean {
  if (ts.isImportDeclaration(statement))
    return statement.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
  return ts.isExportDeclaration(statement) && statement.isTypeOnly;
}
