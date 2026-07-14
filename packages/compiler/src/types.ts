import type { CCompiler } from "@lots/backend-c";
import type { LotsDiagnostic } from "@lots/diagnostics";

export interface BuildOptions {
  entryPath: string;
  outputPath?: string;
  emitC?: boolean;
  mode: "debug" | "release";
  compiler?: CCompiler | null;
  forceCleanup?: boolean;
  sanitize?: boolean;
}

export interface BuildResult {
  exitCode: 0 | 1 | 3;
  diagnostics: LotsDiagnostic[];
  outputPath?: string;
  cPath?: string;
}
