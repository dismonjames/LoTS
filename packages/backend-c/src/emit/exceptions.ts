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
