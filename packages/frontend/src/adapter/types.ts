import type { LotsDiagnostic } from "@lots/diagnostics";
import type { LoModule } from "@lots/loir";

export interface FrontendResult {
  module?: LoModule;
  diagnostics: LotsDiagnostic[];
}

export interface TypeScriptFrontend {
  analyze(entryPath: string): FrontendResult;
}
