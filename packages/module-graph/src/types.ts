export interface ModuleEdge {
  specifier: string;
  targetId: string;
  typeOnly: boolean;
}
export interface ModuleNode {
  id: string;
  path: string;
  packageName?: string;
  edges: ModuleEdge[];
  state: ModuleState;
  bindings: ModuleBinding[];
}
export type ModuleState =
  "uninstantiated" | "instantiated" | "evaluating" | "evaluated" | "failed";
export interface ModuleBinding {
  id: string;
  localName: string;
  kind: "function" | "variable" | "value";
  mutable: boolean;
  initialized: boolean;
}
export interface ModuleGraph {
  entryId: string;
  modules: ModuleNode[];
  evaluationOrder: string[];
  components: string[][];
  shaking?: ShakingReport;
}
export interface ShakingReport {
  retainedModules: string[];
  removedModules: string[];
  retainedExports: string[];
  removedPureExports: string[];
  retainedSideEffectStatements: number;
}
export interface BundledProgram {
  graph: ModuleGraph;
  source: string;
  diagnostics: string[];
}
