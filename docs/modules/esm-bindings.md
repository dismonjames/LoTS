# ESM bindings

Imports and re-exports refer to original native storage rather than copying values, so mutable exports remain live across named, renamed, chained, and star forwarding. Imported bindings are read-only. Top-level function declarations are direct symbols and therefore available in supported cyclic components.

Every exported non-function binding has an initialization flag. Imported reads call a typed reader that checks this flag and throws a catchable ReferenceError-like Error value before touching storage. The deterministic message is `Cannot access '<binding>' before initialization`. Initialized reads return the live value. Evaluation metadata records module states; an exceptional module does not produce a successfully evaluated state.

Namespace imports are statically lowered: `namespace.value` and `namespace.function()` resolve through the same live export linker, including `default`. Dynamic indexing, assignment, deletion, and passing a namespace as a general dynamic object are rejected. Ambiguous star-derived names are never exposed.
