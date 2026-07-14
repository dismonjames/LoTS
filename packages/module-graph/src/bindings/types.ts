export interface ExportOrigin {
  moduleId: string;
  localName: string;
  kind: "function" | "variable" | "value";
  typeText?: string;
  mutable?: boolean;
}

export interface NamedReexport {
  exportedName: string;
  importedName: string;
  targetId: string;
}

export interface ModuleExports {
  local: Map<string, ExportOrigin>;
  named: NamedReexport[];
  stars: string[];
}

export type ResolvedExport =
  | { kind: "resolved"; origin: ExportOrigin }
  | { kind: "missing" }
  | { kind: "ambiguous"; origins: ExportOrigin[] };
