/* eslint-disable @typescript-eslint/no-unused-vars */
import type {
  LoBlock,
  LoCapture,
  LoExpression,
  LoFunction,
  LoModule,
  LoShape,
  LoStatement,
  LoTarget,
  LoType,
} from "@lots/loir";
import { isManagedType } from "@lots/loir";

import type { CFunctionEmitter, EmittedExpression } from "../emitter.js";

export function captureCell(
  context: CFunctionEmitter,
  capture: LoCapture,
): string {
  if (capture.sourceCaptureIndex !== undefined) {
    return `lots_environment_get(lots_environment, ${capture.sourceCaptureIndex}U)`;
  }
  return capture.source.cName;
}

export function readTarget(
  context: CFunctionEmitter,
  target: LoTarget,
): string {
  if (target.access.kind === "capture" || target.symbol.captured) {
    return unbox(
      `lots_cell_get(${context.cellTarget(target)})`,
      target.symbol.type,
    );
  }
  return target.symbol.cName;
}

export function cellTarget(
  context: CFunctionEmitter,
  target: LoTarget,
): string {
  return target.access.kind === "capture"
    ? `lots_environment_get(lots_environment, ${target.access.index}U)`
    : target.symbol.cName;
}

export function rootBase(
  context: CFunctionEmitter,
  level: number,
): { open: string[]; restore: string[] } {
  if (!context.moduleEmitter.usesRuntime()) return { open: [], restore: [] };
  const indent = "  ".repeat(level);
  const name = context.temp("expression_roots");
  return {
    open: [`${indent}size_t ${name} = lots_root_depth();`],
    restore: [`${indent}lots_root_restore(${name});`],
  };
}

export function materialize(
  context: CFunctionEmitter,
  expression: EmittedExpression,
  level: number,
): { lines: string[]; name: string } {
  const indent = "  ".repeat(level);
  const name = context.temp("value");
  const lines = [
    ...expression.lines,
    `${indent}${cType(expression.type)} ${name} = ${expression.value};`,
  ];
  if (isManagedType(expression.type))
    lines.push(`${indent}lots_root_push(&${name});`);
  return { lines, name };
}

export function managedTemp(
  context: CFunctionEmitter,
  level: number,
  value: string,
  lines: string[],
): { lines: string[]; name: string } {
  const indent = "  ".repeat(level);
  const name = context.temp("managed");
  return {
    lines: [
      ...lines,
      `${indent}LotsValue ${name} = ${value};`,
      `${indent}lots_root_push(&${name});`,
    ],
    name,
  };
}

export function temp(context: CFunctionEmitter, label: string): string {
  return `lots_internal_${label}_${context.nextTemporary++}`;
}

function cType(type: LoType): string {
  if (type.kind === "number") return "double";
  if (type.kind === "boolean") return "bool";
  if (type.kind === "void") return "void";
  return "LotsValue";
}

function box(value: string, type: LoType): string {
  if (type.kind === "number") return `lots_value_number(${value})`;
  if (type.kind === "boolean") return `lots_value_boolean(${value})`;
  if (
    type.kind === "undefined" ||
    type.kind === "void" ||
    type.kind === "never"
  )
    return "lots_value_undefined()";
  if (type.kind === "null") return value;
  return value;
}

function unbox(value: string, type: LoType): string {
  if (type.kind === "number") return `lots_value_as_number(${value})`;
  if (type.kind === "boolean") return `lots_value_as_boolean(${value})`;
  return value;
}

function checkedUnbox(value: string, type: LoType): string {
  if (type.kind === "number") return `lots_value_require_number(${value})`;
  if (type.kind === "boolean") return `lots_value_require_boolean(${value})`;
  return value;
}

function isBoxedLoType(type: LoType): boolean {
  return (
    type.kind === "any" ||
    type.kind === "unknown" ||
    type.kind === "union" ||
    type.kind === "value"
  );
}

function primitiveLog(value: string, type: LoType): string {
  if (type.kind === "boolean")
    return `printf("%s\\n", ${value} ? "true" : "false");`;
  if (type.kind === "number") {
    return `if (isnan(${value})) printf("NaN\\n"); else if (isinf(${value})) printf("%s\\n", signbit(${value}) ? "-Infinity" : "Infinity"); else printf("%.15g\\n", ${value});`;
  }
  return `(void)(${value});`;
}

function numberLiteral(value: number): string {
  const text = String(value);
  return /[.eE]/u.test(text) ? text : `${text}.0`;
}

function shapeName(id: string): string {
  return `lots_shape_${id.slice("shape_".length)}`;
}

export function escapeCString(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let result = "";
  for (const byte of bytes) {
    if (byte === 0x22) result += '\\"';
    else if (byte === 0x5c) result += "\\\\";
    else if (byte === 0x0a) result += "\\n";
    else if (byte === 0x0d) result += "\\r";
    else if (byte === 0x09) result += "\\t";
    else if (byte >= 0x20 && byte <= 0x7e) result += String.fromCharCode(byte);
    else result += `\\${byte.toString(8).padStart(3, "0")}`;
  }
  return result;
}

export function sanitizeCIdentifier(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_]/gu, "_");
  return `lots_local_${/^[A-Za-z_]/u.test(cleaned) ? cleaned : `_${cleaned}`}`;
}

export function utf16CodeUnits(value: string): readonly number[] {
  return Array.from({ length: value.length }, (_, index) =>
    value.charCodeAt(index),
  );
}

export function deterministicShapeSymbol(shape: LoShape): string {
  return shape.cName;
}
