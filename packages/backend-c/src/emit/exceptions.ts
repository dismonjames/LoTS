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

export function emitTry(
  context: CFunctionEmitter,
  statement: Extract<LoStatement, { kind: "try" }>,
  level: number,
): string[] {
  const indent = "  ".repeat(level);
  const id = context.temp("try");
  const regionRoots = context.temp("try_roots");
  const lines: string[] = [
    `${indent}size_t ${regionRoots} = lots_root_depth();`,
  ];
  if (statement.finallyBlock) {
    lines.push(
      `${indent}LotsValue ${id}_pending = lots_value_undefined();`,
      `${indent}lots_root_push(&${id}_pending);`,
      `${indent}bool ${id}_has_pending = false;`,
      `${indent}LotsExceptionFrame ${id}_finally_frame;`,
      `${indent}lots_exception_push(&${id}_finally_frame);`,
      `${indent}if (setjmp(${id}_finally_frame.buffer) == 0) {`,
    );
    lines.push(...context.emitTryCatchCore(statement, level + 1, id));
    lines.push(
      `${indent}  lots_exception_pop(&${id}_finally_frame);`,
      `${indent}} else {`,
      `${indent}  ${id}_pending = lots_exception_current();`,
      `${indent}  ${id}_has_pending = true;`,
      `${indent}  lots_exception_pop(&${id}_finally_frame);`,
      `${indent}}`,
      ...context.emitScopedBlock(statement.finallyBlock, level),
      `${indent}if (${id}_has_pending) lots_throw(${id}_pending);`,
    );
    lines.push(`${indent}lots_root_restore(${regionRoots});`);
    return lines;
  }
  lines.push(
    ...context.emitTryCatchCore(statement, level, id),
    `${indent}lots_root_restore(${regionRoots});`,
  );
  return lines;
}

export function emitTryCatchCore(
  context: CFunctionEmitter,
  statement: Extract<LoStatement, { kind: "try" }>,
  level: number,
  id: string,
): string[] {
  const indent = "  ".repeat(level);
  const lines = [
    `${indent}size_t ${id}_catch_roots = lots_root_depth();`,
    `${indent}LotsExceptionFrame ${id}_catch_frame;`,
    `${indent}lots_exception_push(&${id}_catch_frame);`,
    `${indent}if (setjmp(${id}_catch_frame.buffer) == 0) {`,
    ...context.emitScopedBlock(statement.tryBlock, level + 1),
    `${indent}  lots_exception_pop(&${id}_catch_frame);`,
    `${indent}} else {`,
    `${indent}  LotsValue ${id}_caught = lots_exception_current();`,
    `${indent}  lots_exception_pop(&${id}_catch_frame);`,
    `${indent}  lots_root_push(&${id}_caught);`,
  ];
  if (statement.catchBlock && statement.catchVariable) {
    if (statement.catchVariable.captured) {
      lines.push(
        `${indent}  LotsValue ${statement.catchVariable.cName} = lots_cell_new(${id}_caught);`,
        `${indent}  lots_root_push(&${statement.catchVariable.cName});`,
      );
    } else {
      lines.push(
        `${indent}  LotsValue ${statement.catchVariable.cName} = ${id}_caught;`,
        `${indent}  lots_root_push(&${statement.catchVariable.cName});`,
      );
    }
    lines.push(...context.emitBlockContents(statement.catchBlock, level + 1));
    lines.push(`${indent}  lots_root_restore(${id}_catch_roots);`);
  } else {
    lines.push(`${indent}  lots_throw(${id}_caught);`);
  }
  lines.push(`${indent}}`);
  return lines;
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
