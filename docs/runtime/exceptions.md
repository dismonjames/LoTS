# Native exception propagation

LoTS exceptions use runtime-managed linked `LotsExceptionFrame` records containing `jmp_buf`, the previous handler, and precise root depth. Generated try regions push a frame before `setjmp` and pop it on every normal or caught path. Throw stores a boxed payload, marks it as a runtime root, restores roots created after the target frame, and performs `longjmp`.

Strings, numbers, booleans, null, supported objects, and minimal Error values may be thrown. Array bounds checks create a catchable Error. `new Error(message)` produces a managed record with `name` and `message`; catch code may read `.message`. Stack traces and general class construction are not implemented.

Catch bindings are ordinary managed roots scoped to their generated catch region. Rethrow transfers the same boxed value. Nested native function calls require no compiler-inserted polling because `longjmp` targets the active handler and its saved root depth removes roots from every unwound call frame.

Finally uses an outer exception guard around the inner try/catch. A thrown value from try or catch is saved and rooted, finally executes, and the pending value is rethrown afterward. A new throw from finally naturally replaces the pending completion. Normal fallthrough also executes finally. Return, break, and continue crossing finally are rejected with `LOTS1016`; arbitrary completion-record rewriting belongs to a later milestone.
