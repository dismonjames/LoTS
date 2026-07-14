# Dynamic objects

Generated object literals begin in fixed shape mode with immutable process-lifetime metadata and boxed slots. Static accesses retain numeric slot operations. A dynamic property addition appends an insertion-ordered string key/value entry and marks the instance dictionary-backed; replacement preserves order. Computed keys must be strings.

Missing dynamic properties return undefined. Access through null or undefined and access through unsupported primitives throws a catchable TypeError. `delete` clears fixed slots or removes dictionary entries and their GC references; deleting a missing property returns true. Array-index deletion is diagnosed. The `in` operator checks present fixed and dictionary entries without consulting prototypes.
