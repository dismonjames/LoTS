# Module graph

Graph construction begins at one canonical entry and follows static runtime imports/re-exports exactly once. Type-only edges are excluded. Each node records its stable traversal ID, canonical source path, package identity, and ordered edges. Tarjan SCC analysis is isolated from graph discovery; component and dependency evaluation orders are deterministic.

Export collection records local declarations, named forwarding, and star sources separately. Recursive linking resolves every imported name to an original `(module ID, local binding, kind, type)` identity. Recursion guards terminate re-export cycles. Explicit names override stars, `default` is excluded from stars, duplicate paths to one origin collapse, and distinct origins become an ambiguity diagnostic.

The current backend boundary links the reachable graph into one module-aware source program before ordinary LoIR lowering. Generated symbols use graph IDs, not absolute paths. Module state and binding initialization flags are emitted deterministically. Managed module globals are handled by the existing frontend/backend global-root path and survive GC.

`lots inspect graph` reports modules, package modules, edges, SCCs, evaluation order, retained exports, removed pure exports, side effects, and warnings in human or stable JSON form.
