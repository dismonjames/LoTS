# Precise mark-and-sweep garbage collector

The Milestone 1 collector is stop-the-world, non-moving, non-generational, and single-threaded. It is not reference counting and does not conservatively scan C stack memory.

Generated code pushes addresses of exact `LotsValue` locals and managed temporaries onto a runtime root stack. Lexical blocks, statements, loop iterations, calls, catches, and try regions record a depth and restore it when values stop being live. Exception frames also record root depth; throwing restores it before `longjmp`, preventing stale pointers into unwound native frames. The current exception payload remains an explicit runtime root until retrieved.

Marking uses an iterative heap-object work stack. The collector starts at registered roots and the pending exception, marks each object once, and traverses array elements, object slots, closure environments, environment cells, cell contents, and Error strings. Mark bits stop self-cycles and mutually recursive graphs without C recursion.

Milestone 2 also traces dictionary property keys and values, heterogeneous arrays, boxed closure arguments and returns, JSON containers, and TypeError payloads. Deleted entries are cleared before becoming unreachable. JSON parsing roots its current container and child values across allocating helpers.

Sweep walks the allocation list, clears marks on survivors, and destroys unmarked object-specific storage plus the common allocation. Owned UTF-16 buffers, array capacities, object slots, and environment cell arrays contribute to live/freed byte statistics. Shutdown removes roots, collects, and releases all remaining process-owned heap objects.

Collection normally begins after allocated live bytes cross an adaptive threshold. After collection, the next threshold is at least 64 KiB and otherwise approximately twice live bytes plus 64 KiB. `LOTS_GC_STRESS=1` collects before managed allocations. `LOTS_GC_STATS=1` prints collections, total allocated, live, freed, and threshold values to stderr at shutdown. Neither variable changes TypeScript syntax.

The clang sanitizer suite enables AddressSanitizer and UndefinedBehaviorSanitizer, keeps frame pointers, and runs arrays, nested objects, closures, exceptions, cycles, and repeated stress allocations. Leak detection remains enabled; immutable generated shape metadata is static C data rather than heap allocation.
