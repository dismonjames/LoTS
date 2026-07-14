# Native JSON

`JSON.parse` is a bounded native UTF-16 parser for null, booleans, finite numbers, strings, arrays, and objects. It rejects invalid escapes, malformed numbers, trailing input, and nesting beyond 256 levels with catchable SyntaxError-like values. Parsed containers are rooted while children allocate.

`JSON.stringify` supports null, booleans, numbers, strings, arrays, and objects. Non-finite numbers become null; undefined object properties are omitted; undefined array entries become null; top-level undefined returns undefined. Property order is deterministic. Cycles, closures, errors, and unsupported heap values throw catchable TypeError values. Replacer, indentation, `toJSON`, symbols, and bigint are unsupported.
