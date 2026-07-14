import ts from "typescript";
import { STRING_TYPE, type LoStatement } from "@lots/loir";
import { sourceSpan } from "../adapter/source-span.js";
import { isDynamicOperationType } from "../dynamic/types.js";
import type { LoweringContext } from "./context.js";
import { assignmentOperator, isAssignmentToken } from "./syntax.js";

export function lowerExpressionStatement(
  context: LoweringContext,
  node: ts.ExpressionStatement,
): LoStatement {
  const expression = node.expression;
  if (ts.isCallExpression(expression) && context.isConsoleLog(expression))
    return context.lowerConsoleLog(expression);
  if (
    ts.isBinaryExpression(expression) &&
    isAssignmentToken(expression.operatorToken.kind)
  )
    return lowerAssignment(context, node, expression);
  return {
    kind: "expression",
    expression: context.lowerExpression(expression),
    span: sourceSpan(context.source, node),
  };
}

function lowerAssignment(
  context: LoweringContext,
  node: ts.ExpressionStatement,
  expression: ts.BinaryExpression,
): LoStatement {
  const value = context.lowerExpression(expression.right);
  if (ts.isIdentifier(expression.left)) {
    const target = context.resolveTarget(expression.left);
    if ("mutable" in target.symbol && !target.symbol.mutable)
      context.fail(
        "LOTS2003",
        `cannot assign to const '${target.symbol.name}'`,
        expression.left,
      );
    context.requireCompatible(target.symbol.type, value.type, expression.right);
    if (expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken)
      context.requireKind(
        target.symbol.type,
        "number",
        expression.left,
        "compound assignment",
      );
    return {
      kind: "assignment",
      target,
      operator: assignmentOperator(expression.operatorToken.kind),
      value,
      span: sourceSpan(context.source, node),
    };
  }
  if (expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken)
    context.fail(
      "LOTS1007",
      "compound assignment is only supported for variables",
      expression.left,
    );
  if (ts.isPropertyAccessExpression(expression.left))
    return lowerPropertyAssignment(
      context,
      node,
      expression.left,
      value,
      expression.right,
    );
  if (ts.isElementAccessExpression(expression.left))
    return lowerIndexAssignment(
      context,
      node,
      expression.left,
      value,
      expression.right,
    );
  return context.fail(
    "LOTS1023",
    "unsupported assignment target",
    expression.left,
  );
}

function lowerPropertyAssignment(
  context: LoweringContext,
  node: ts.ExpressionStatement,
  left: ts.PropertyAccessExpression,
  value: import("@lots/loir").LoExpression,
  right: ts.Expression,
): LoStatement {
  const object = context.lowerExpression(left.expression);
  if (isDynamicOperationType(object.type)) {
    return {
      kind: "expression",
      expression: {
        kind: "dynamic-set",
        object,
        key: {
          kind: "string",
          value: left.name.text,
          type: STRING_TYPE,
          span: sourceSpan(context.source, left.name),
        },
        value,
        type: value.type,
        span: sourceSpan(context.source, left.parent),
      },
      span: sourceSpan(context.source, node),
    };
  }
  const property = context.objectProperty(object.type, left.name.text, left);
  context.requireCompatible(property.type, value.type, right);
  return {
    kind: "property-assignment",
    object,
    shapeId: object.type.kind === "object" ? object.type.shapeId : "",
    property: property.name,
    slot: property.slot,
    value,
    span: sourceSpan(context.source, node),
  };
}

function lowerIndexAssignment(
  context: LoweringContext,
  node: ts.ExpressionStatement,
  left: ts.ElementAccessExpression,
  value: import("@lots/loir").LoExpression,
  right: ts.Expression,
): LoStatement {
  const array = context.lowerExpression(left.expression);
  if (!left.argumentExpression)
    context.fail("LOTS1023", "array assignment requires an index", left);
  const index = context.lowerExpression(left.argumentExpression);
  if (isDynamicOperationType(array.type)) {
    return {
      kind: "expression",
      expression: {
        kind: "dynamic-set",
        object: array,
        key: index,
        value,
        type: value.type,
        span: sourceSpan(context.source, left.parent),
      },
      span: sourceSpan(context.source, node),
    };
  }
  context.requireKind(
    array.type,
    "array",
    left.expression,
    "indexed assignment",
  );
  context.requireKind(
    index.type,
    "number",
    left.argumentExpression,
    "array index",
  );
  if (array.type.kind === "array")
    context.requireCompatible(array.type.elementType, value.type, right);
  return {
    kind: "index-assignment",
    array,
    index,
    value,
    span: sourceSpan(context.source, node),
  };
}
