# Shape transitions and dictionary promotion

Compile-time shapes retain deterministic IDs, normalized property order, and stable slot indexes. Milestone 2 deliberately uses a simple transition policy: the first new dynamic property promotes that object instance to an insertion-ordered dictionary extension while preserving its fixed slots. Equivalent generated literals still reuse compile-time shapes; runtime-created keys do not mutate global shape metadata.

This policy avoids a premature hidden-class optimizer and transition cache. Dictionary keys and values are traced precisely, deleted entries are cleared, and JSON serialization follows fixed-slot order followed by dictionary insertion order.
