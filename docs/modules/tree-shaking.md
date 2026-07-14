# Conservative tree shaking

Graph reachability is whole-program and entry-driven: undiscovered modules are absent, side-effect imports are followed, and type-only imports are omitted. Binding reachability resolves through re-export chains and namespace requirements to original identities.

The only declaration-level removal currently performed is an unused exported literal with no local reference. Literal initializers are side-effect-free and cannot throw in this subset. Used exports, re-export origins, namespace-visible values, function declarations, calls, allocations, JSON parsing, throws, dynamic operations, and uncertain initializers remain. Package `sideEffects` metadata is recorded but never trusted to remove uncertain code.

The graph report lists retained modules/exports, removed pure exports, and retained side-effect statement counts. This is a safety mechanism, not an optimization claim.
