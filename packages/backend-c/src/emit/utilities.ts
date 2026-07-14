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

import type { EmittedExpression } from "../emitter.js";
import type { CFunctionEmitter } from "./function-emitter.js";
import { cType, unbox } from "./c-values.js";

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
