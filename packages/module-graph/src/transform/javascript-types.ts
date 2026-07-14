import ts from "typescript";

export function annotateJavaScriptFunction(
  node: ts.Node,
  sourceIsJavaScript: boolean,
): ts.Node {
  if (!sourceIsJavaScript) return node;
  if (ts.isFunctionDeclaration(node))
    return ts.factory.updateFunctionDeclaration(
      node,
      node.modifiers,
      node.asteriskToken,
      node.name,
      node.typeParameters,
      parameters(node.parameters),
      node.type ?? ts.factory.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword),
      node.body,
    );
  if (ts.isFunctionExpression(node))
    return ts.factory.updateFunctionExpression(
      node,
      node.modifiers,
      node.asteriskToken,
      node.name,
      node.typeParameters,
      parameters(node.parameters),
      node.type ?? ts.factory.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword),
      node.body,
    );
  if (ts.isArrowFunction(node))
    return ts.factory.updateArrowFunction(
      node,
      node.modifiers,
      node.typeParameters,
      parameters(node.parameters),
      node.type ?? ts.factory.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword),
      node.equalsGreaterThanToken,
      node.body,
    );
  return node;
}

function parameters(
  values: ts.NodeArray<ts.ParameterDeclaration>,
): readonly ts.ParameterDeclaration[] {
  return values.map((parameter) =>
    ts.factory.updateParameterDeclaration(
      parameter,
      parameter.modifiers,
      parameter.dotDotDotToken,
      parameter.name,
      parameter.questionToken,
      parameter.type ??
        ts.factory.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword),
      parameter.initializer,
    ),
  );
}
