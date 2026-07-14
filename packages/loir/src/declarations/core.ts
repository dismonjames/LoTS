import type { LoNodeBase } from "../metadata/source.js";
import type { LoBlock } from "../statements/core.js";
import type { LoType } from "../types/core.js";

export interface LoShapeProperty {
  name: string;
  type: LoType;
  slot: number;
}
export interface LoShape {
  id: string;
  cName: string;
  properties: LoShapeProperty[];
}
export interface LoModule extends LoNodeBase {
  functions: LoFunction[];
  entry: LoBlock;
  shapes: LoShape[];
}
export interface LoCapture {
  symbolId: string;
  source: LoVariable | LoParameter;
  sourceCaptureIndex?: number;
}
export interface LoFunction extends LoNodeBase {
  id: string;
  name: string;
  cName: string;
  parameters: LoParameter[];
  returnType: LoType;
  body: LoBlock;
  closure: boolean;
  captures: LoCapture[];
}
export interface LoParameter extends LoNodeBase {
  id: string;
  name: string;
  cName: string;
  type: LoType;
  captured: boolean;
  ownerId: string;
}
export interface LoVariable extends LoNodeBase {
  id: string;
  name: string;
  cName: string;
  type: LoType;
  mutable: boolean;
  captured: boolean;
  ownerId: string;
}
export type LoValueSymbol = LoVariable | LoParameter;
export type LoAccess = { kind: "local" } | { kind: "capture"; index: number };
export interface LoTarget {
  symbol: LoValueSymbol;
  access: LoAccess;
}
