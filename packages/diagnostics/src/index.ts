export interface DiagnosticLocation {
  filePath: string;
  line: number;
  column: number;
  length?: number;
  excerpt?: string;
}

export interface LotsDiagnostic {
  code: `LOTS${number}`;
  message: string;
  location?: DiagnosticLocation;
  notes?: string[];
}

export class LotsError extends Error {
  constructor(
    readonly diagnostic: LotsDiagnostic,
    readonly exitCode: 1 | 2 | 3 | 4 = 1,
  ) {
    super(diagnostic.message);
    this.name = "LotsError";
  }
}

export function formatDiagnostic(diagnostic: LotsDiagnostic): string {
  const lines = [`${diagnostic.code}: ${diagnostic.message}`];
  const location = diagnostic.location;
  if (location) {
    lines.push("", `${location.filePath}:${location.line}:${location.column}`);
    if (location.excerpt !== undefined) {
      const width = Math.max(1, location.length ?? 1);
      lines.push(
        `  ${location.excerpt}`,
        `  ${" ".repeat(Math.max(0, location.column - 1))}${"^".repeat(width)}`,
      );
    }
  }
  for (const note of diagnostic.notes ?? []) lines.push(`note: ${note}`);
  return lines.join("\n");
}

export function formatDiagnostics(
  diagnostics: readonly LotsDiagnostic[],
): string {
  return diagnostics.map(formatDiagnostic).join("\n\n");
}
