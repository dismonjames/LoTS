import type { ModuleGraph, ModuleNode } from "../types.js";
import type { ExportOrigin, ModuleExports, ResolvedExport } from "./types.js";

export class ExportLinker {
  private readonly modules: Map<string, ModuleNode>;
  private readonly cache = new Map<string, ResolvedExport>();

  constructor(
    graph: ModuleGraph,
    private readonly exportsByModule: Map<string, ModuleExports>,
  ) {
    this.modules = new Map(graph.modules.map((module) => [module.id, module]));
  }

  resolve(moduleId: string, name: string): ResolvedExport {
    return this.resolveInternal(moduleId, name, new Set());
  }

  names(moduleId: string): string[] {
    return [...this.collectNames(moduleId, new Set())].sort();
  }

  diagnostics(): string[] {
    const diagnostics: string[] = [];
    for (const moduleId of [...this.modules.keys()].sort()) {
      for (const name of this.names(moduleId)) {
        const result = this.resolve(moduleId, name);
        if (result.kind === "ambiguous")
          diagnostics.push(
            `ambiguous star export '${name}' in ${this.modules.get(moduleId)?.path ?? moduleId}`,
          );
      }
      for (const reexport of this.exportsByModule.get(moduleId)?.named ?? []) {
        if (
          this.resolve(reexport.targetId, reexport.importedName).kind ===
          "missing"
        )
          diagnostics.push(
            `re-exported name '${reexport.importedName}' is not exported by ${this.modules.get(reexport.targetId)?.path ?? reexport.targetId}`,
          );
      }
    }
    return diagnostics;
  }

  private resolveInternal(
    moduleId: string,
    name: string,
    active: Set<string>,
  ): ResolvedExport {
    const key = `${moduleId}\0${name}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    if (active.has(key)) return { kind: "missing" };
    active.add(key);
    const moduleExports = this.exportsByModule.get(moduleId);
    const local = moduleExports?.local.get(name);
    if (local)
      return this.finish(key, active, { kind: "resolved", origin: local });
    const named = moduleExports?.named.find(
      (item) => item.exportedName === name,
    );
    if (named)
      return this.finish(
        key,
        active,
        this.resolveInternal(named.targetId, named.importedName, active),
      );
    if (name === "default")
      return this.finish(key, active, { kind: "missing" });
    const origins = new Map<string, ExportOrigin>();
    for (const targetId of moduleExports?.stars ?? []) {
      const candidate = this.resolveInternal(targetId, name, active);
      if (candidate.kind === "resolved")
        origins.set(originKey(candidate.origin), candidate.origin);
      if (candidate.kind === "ambiguous")
        for (const origin of candidate.origins)
          origins.set(originKey(origin), origin);
    }
    const values = [...origins.values()];
    const only = values[0];
    const result: ResolvedExport =
      values.length === 0
        ? { kind: "missing" }
        : values.length === 1 && only
          ? { kind: "resolved", origin: only }
          : { kind: "ambiguous", origins: values };
    return this.finish(key, active, result);
  }

  private finish(
    key: string,
    active: Set<string>,
    result: ResolvedExport,
  ): ResolvedExport {
    active.delete(key);
    this.cache.set(key, result);
    return result;
  }

  private collectNames(moduleId: string, active: Set<string>): Set<string> {
    if (active.has(moduleId)) return new Set();
    active.add(moduleId);
    const moduleExports = this.exportsByModule.get(moduleId);
    const names = new Set(moduleExports?.local.keys());
    for (const item of moduleExports?.named ?? []) names.add(item.exportedName);
    for (const targetId of moduleExports?.stars ?? [])
      for (const name of this.collectNames(targetId, active))
        if (name !== "default") names.add(name);
    active.delete(moduleId);
    return names;
  }
}

function originKey(origin: ExportOrigin): string {
  return `${origin.moduleId}\0${origin.localName}`;
}
