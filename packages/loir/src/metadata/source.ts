export interface SourceSpan {
  filePath: string;
  start: number;
  length: number;
  line: number;
  column: number;
}

export interface LoNodeBase {
  span: SourceSpan;
}
