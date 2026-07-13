# Managed value and heap model

`LotsValue` is an internal tagged union with undefined, null, number, boolean, and heap tags. It is never exposed as custom TypeScript syntax. Generated code keeps primitive arithmetic unboxed and boxes values only for aggregate slots, closure calls, cells, roots, and exceptions.

Every managed allocation begins with `LotsHeapObject`: kind, mark bit, owned byte size, and next-allocation pointer. Object addresses never move. Kinds cover strings, arrays, fixed objects, closures, environments, cells, and errors.

Strings own UTF-16 code units and are immutable. `.length` is the unit count, preserving JavaScript surrogate-pair behavior. Printing walks UTF-16, combines valid surrogate pairs, replaces isolated surrogates, and writes UTF-8; embedded null units are written as bytes rather than treated as C terminators. Equality compares code-unit content.

Arrays own a length, capacity, and boxed `LotsValue` buffer. Capacity doubles with overflow checks; push never exposes the buffer address. Reads and writes validate finite integral non-negative indexes. Out-of-bounds operations throw a catchable runtime Error in this milestone rather than implementing JavaScript undefined/sparse-array behavior.

Fixed objects point to process-lifetime immutable `LotsShape` metadata and own boxed slots. Shape metadata contains a deterministic ID, property order/names, and slot count; LoIR carries resolved slot numbers, so runtime property hashing is unnecessary. Structurally identical normalized layouts reuse metadata within a module where the frontend can resolve them equivalently.

Closures contain a native boxed function pointer, arity, and managed environment. Environments contain cell values. Captured bindings use non-moving `LotsCell` records, so sibling closures and returned closures observe the same mutations. Arrays/objects may store closures, and closure/environment/cell cycles are traced normally.
