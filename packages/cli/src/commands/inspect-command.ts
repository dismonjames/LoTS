import { relative, resolve } from "node:path";
import { buildModuleGraph } from "@lots/module-graph";
import { OfficialModuleResolver, compilerOptions } from "@lots/module-resolver";

export function inspectGraph(entry: string, json: boolean): string {
  const result = buildModuleGraph(resolve(entry));
  const graph = {
    ...result.graph,
    modules: result.graph.modules.map((module) => ({
      ...module,
      path: relative(process.cwd(), module.path),
    })),
  };
  if (json) return JSON.stringify(graph, null, 2);
  const packageModules = graph.modules.filter((module) => module.packageName);
  return [
    `Entry: ${graph.entryId}`,
    `Modules: ${graph.modules.length} (${graph.modules.length - packageModules.length} local, ${packageModules.length} package)`,
    ...graph.modules.map((module) => `${module.id}  ${module.path}`),
    `Evaluation: ${graph.evaluationOrder.join(" -> ")}`,
    `Components: ${graph.components.map((component) => `[${component.join(", ")}]`).join(" ")}`,
    `Retained exports: ${graph.shaking?.retainedExports.join(", ") || "none"}`,
    `Removed pure exports: ${graph.shaking?.removedPureExports.join(", ") || "none"}`,
    `Retained side effects: ${graph.shaking?.retainedSideEffectStatements ?? 0}`,
    `Warnings: ${result.diagnostics.join("; ") || "none"}`,
  ].join("\n");
}

export function inspectResolution(
  specifier: string,
  importer: string,
  json: boolean,
): string {
  const from = resolve(importer);
  const result = new OfficialModuleResolver(
    compilerOptions(from),
    true,
  ).resolve(specifier, from);
  const normalized = Object.fromEntries(
    Object.entries(result).map(([key, value]) => [
      key,
      key.toLowerCase().includes("path") || key === "packageRoot"
        ? relative(process.cwd(), String(value))
        : value,
    ]),
  );
  if (json) return JSON.stringify(normalized, null, 2);
  return Object.entries(normalized)
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join("\n");
}
