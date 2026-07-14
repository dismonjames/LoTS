import ts from "typescript";
import {
  BOOLEAN_TYPE,
  NUMBER_TYPE,
  STRING_TYPE,
  UNDEFINED_TYPE,
  VALUE_TYPE,
  type LoExpression,
  type LoType,
} from "@lots/loir";
import { sourceSpan } from "../adapter/source-span.js";
import { isDynamicOperationType } from "../dynamic/types.js";
import type { LoweringContext } from "./context.js";

export function lowerCall(
  context: LoweringContext,
  node: ts.CallExpression,
): LoExpression {
  if (context.isConsoleLog(node))
    context.fail(
      "LOTS1008",
      "console.log is only supported as a standalone statement",
      node,
    );
  if (isArrayTest(node)) {
    if (node.arguments.length !== 1 || !node.arguments[0])
      context.fail("LOTS2005", "Array.isArray expects one argument", node);
    return {
      kind: "type-test",
      expected: "array",
      value: context.lowerExpression(node.arguments[0]),
      type: BOOLEAN_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  if (isJsonCall(node)) {
    if (node.arguments.length !== 1 || !node.arguments[0])
      context.fail(
        "LOTS1039",
        "JSON operations accept exactly one argument",
        node,
      );
    const operation = node.expression.name.text as "parse" | "stringify";
    return {
      kind: "json",
      operation,
      value: context.lowerExpression(node.arguments[0]),
      type:
        operation === "parse"
          ? { kind: "any" }
          : { kind: "union", members: [STRING_TYPE, UNDEFINED_TYPE] },
      span: sourceSpan(context.source, node),
    };
  }
  if (
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "push"
  )
    return lowerArrayPush(context, node);
  if (ts.isIdentifier(node.expression)) {
    const direct = context.directFunctions.get(
      context.symbolAt(node.expression),
    );
    if (direct) {
      return {
        kind: "call",
        functionId: direct.id,
        cName: direct.cName,
        arguments: lowerArguments(
          context,
          node,
          direct.parameters.map((parameter) => parameter.type),
          direct.name,
        ),
        type: direct.returnType,
        span: sourceSpan(context.source, node),
      };
    }
  }
  const callee = context.lowerExpression(node.expression);
  if (isDynamicOperationType(callee.type)) {
    return {
      kind: "dynamic-call",
      callee,
      arguments: node.arguments.map((argument) =>
        context.lowerExpression(argument),
      ),
      type: context.mapType(
        context.checker.getTypeAtLocation(node),
        node,
        true,
      ),
      span: sourceSpan(context.source, node),
    };
  }
  context.requireKind(
    callee.type,
    "function",
    node.expression,
    "indirect call",
  );
  if (callee.type.kind !== "function")
    context.internal("function type narrowing failed", node);
  return {
    kind: "indirect-call",
    callee,
    arguments: lowerArguments(context, node, callee.type.parameters, "closure"),
    type: callee.type.returnType,
    span: sourceSpan(context.source, node),
  };
}

function lowerArrayPush(
  context: LoweringContext,
  node: ts.CallExpression,
): LoExpression {
  const expression = node.expression;
  if (!ts.isPropertyAccessExpression(expression))
    return context.internal("array push target missing", node);
  const array = context.lowerExpression(expression.expression);
  context.requireKind(array.type, "array", expression.expression, "array push");
  if (node.arguments.length !== 1)
    context.fail("LOTS1027", "array.push requires one argument", node);
  const argument = node.arguments[0];
  if (!argument || array.type.kind !== "array")
    context.internal("array.push lowering failed", node);
  const value = context.lowerExpression(argument);
  context.requireCompatible(array.type.elementType, value.type, argument);
  return {
    kind: "array-push",
    array,
    value,
    type: NUMBER_TYPE,
    span: sourceSpan(context.source, node),
  };
}

export function lowerArguments(
  context: LoweringContext,
  node: ts.CallExpression,
  parameters: LoType[],
  name: string,
): LoExpression[] {
  if (node.arguments.length !== parameters.length)
    context.fail(
      "LOTS2005",
      `${name} expects ${parameters.length} arguments, got ${node.arguments.length}`,
      node,
    );
  return node.arguments.map((argument, index) => {
    const expected = parameters[index];
    if (!expected) context.internal("call parameter missing", node);
    const value = context.lowerExpression(argument);
    context.requireCompatible(expected, value.type, argument);
    return value;
  });
}

export function lowerNew(
  context: LoweringContext,
  node: ts.NewExpression,
): LoExpression {
  if (ts.isIdentifier(node.expression) && node.expression.text === "Error") {
    if (!node.arguments || node.arguments.length !== 1 || !node.arguments[0])
      context.fail("LOTS1028", "new Error requires one string argument", node);
    const message = context.lowerExpression(node.arguments[0]);
    context.requireKind(
      message.type,
      "string",
      node.arguments[0],
      "Error message",
    );
    return {
      kind: "new-error",
      message,
      type: VALUE_TYPE,
      span: sourceSpan(context.source, node),
    };
  }
  return context.fail(
    "LOTS1020",
    "constructors and classes are not supported",
    node,
  );
}

function isArrayTest(node: ts.CallExpression): boolean {
  return (
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === "Array" &&
    node.expression.name.text === "isArray"
  );
}

function isJsonCall(node: ts.CallExpression): node is ts.CallExpression & {
  expression: ts.PropertyAccessExpression;
} {
  return (
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === "JSON" &&
    (node.expression.name.text === "parse" ||
      node.expression.name.text === "stringify")
  );
}
