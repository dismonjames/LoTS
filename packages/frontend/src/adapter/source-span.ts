import type ts from "typescript";

export function sourceSpan(sourceFile: ts.SourceFile, node: ts.Node) {
  const start = node.getStart(sourceFile);
  const location = sourceFile.getLineAndCharacterOfPosition(start);
  return {
    filePath: sourceFile.fileName,
    start,
    length: node.getEnd() - start,
    line: location.line + 1,
    column: location.character + 1,
  };
}
