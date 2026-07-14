# Dynamic values

`LotsValue` is a portable C11 tagged union with deterministic tags for undefined, null, boolean, number, and heap. Constructors and predicates are centralized. Typed numbers and booleans stay unboxed until an aggregate, closure, root, exception, or dynamic boundary requires boxing. Narrowed boxed values use checked accessors that throw catchable TypeError values rather than reading an inactive union member.

`any` permits boxed native operations. `unknown` remains unusable until the TypeScript checker narrows it. Null and undefined have distinct tags. Truthiness matches JavaScript for supported values: undefined, null, false, signed zero, NaN, and empty strings are false; other numbers, nonempty strings, and all heap aggregates/callables are true.

Dynamic `+` supports numeric addition and primitive string concatenation. Arithmetic requires numbers. Relational operations accept number pairs or string pairs. Strict equality compares primitive values, strings by UTF-16 content, and other heap values by identity. Object-to-primitive coercion throws TypeError. Console formatting is deterministic: shallow arrays/objects/functions print `[object Array]`, `[object Object]`, and `[Function]`.
