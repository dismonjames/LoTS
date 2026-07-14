export type SourceKind = "ts" | "mts" | "js" | "mjs" | "declaration";
export interface ResolutionResult {
  specifier: string;
  importerPath: string;
  resolvedPath?: string;
  canonicalPath?: string;
  sourceKind?: SourceKind;
  packageName?: string;
  packageRoot?: string;
  packageVersion?: string;
  packageType?: "module" | "commonjs";
  packageSubpath?: string;
  selectedCondition?: string;
  typeDeclarationPath?: string;
  runtimeTargetPath?: string;
  packageDiagnostic?: string;
  resolutionConditions?: string[];
  diagnostic?: string;
}
