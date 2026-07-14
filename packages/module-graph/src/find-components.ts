import type { ModuleGraph, ModuleNode } from "./types.js";
export function findComponents(nodes: ModuleNode[]): string[][] {
  let next = 0;
  const indexes = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const active = new Set<string>();
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const result: string[][] = [];
  const visit = (id: string): void => {
    indexes.set(id, next);
    low.set(id, next++);
    stack.push(id);
    active.add(id);
    for (const edge of byId.get(id)?.edges ?? []) {
      if (!indexes.has(edge.targetId)) {
        visit(edge.targetId);
        low.set(id, Math.min(low.get(id) ?? 0, low.get(edge.targetId) ?? 0));
      } else if (active.has(edge.targetId))
        low.set(
          id,
          Math.min(low.get(id) ?? 0, indexes.get(edge.targetId) ?? 0),
        );
    }
    if (low.get(id) !== indexes.get(id)) return;
    const component: string[] = [];
    while (stack.length) {
      const member = stack.pop();
      if (!member) break;
      active.delete(member);
      component.push(member);
      if (member === id) break;
    }
    result.push(component.sort());
  };
  for (const node of nodes) if (!indexes.has(node.id)) visit(node.id);
  return result;
}

export function evaluationOrder(
  graph: Pick<ModuleGraph, "entryId" | "modules">,
): string[] {
  const byId = new Map(graph.modules.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const order: string[] = [];
  const visit = (id: string): void => {
    if (seen.has(id)) return;
    seen.add(id);
    for (const edge of byId.get(id)?.edges ?? [])
      if (!edge.typeOnly) visit(edge.targetId);
    order.push(id);
  };
  visit(graph.entryId);
  return order;
}
