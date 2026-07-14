import { readFileSync } from "node:fs";
import ts from "typescript";
import type { LotsDiagnostic } from "@lots/diagnostics";

export function convertTypeScriptDiagnostic(
  diagnostic: ts.Diagnostic,
  fallback: ts.SourceFile,
): LotsDiagnostic {
  const file = diagnostic.file ?? fallback;
  const start = diagnostic.start ?? 0;
  const location = file.getLineAndCharacterOfPosition(start);
  const source = readFileSync(file.fileName, "utf8");
  const excerpt = source.split(/\r?\n/u)[location.line] ?? "";
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
  const closureArity = diagnostic.code === 2554;
  return {
    code: closureArity ? "LOTS2005" : "LOTS1001",
    message: closureArity
      ? `invalid function or closure arity: ${message}`
      : `TypeScript TS${diagnostic.code}: ${message}`,
    location: {
      filePath: file.fileName,
      line: location.line + 1,
      column: location.character + 1,
      length: Math.max(1, diagnostic.length ?? 1),
      excerpt,
    },
  };
}
