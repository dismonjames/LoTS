# Milestone 2: Dynamic Native Core

The official TypeScript checker remains the sole parser, binder, and type authority. Typed primitive and fixed-layout operations retain direct C paths. `any`, narrowed `unknown`, unions, and dynamic operations lower to explicit boxed LoIR nodes and deterministic C calls over `LotsValue`. Unsupported source evaluation receives a diagnostic; no interpreter, bytecode VM, JIT, or JavaScript engine exists.

LoIR distinguishes any, unknown, union, null, and undefined and represents box, checked unbox, truthiness, type tests, dynamic unary/binary operations, properties, calls, delete, `in`, and JSON intrinsics. Branch references use TypeScript's narrowed type and a checked native unbox where required.

Runtime modules separate value/truthiness, operators, calls, dynamic objects, errors, JSON parsing, and JSON serialization. Generated fixed shapes still use direct numeric slots. Adding or deleting through a dynamic view promotes the instance to its insertion-ordered dictionary extension; fixed slots remain stable. Runtime feature discovery has an explicit deterministic dependency order and the CLI supplies every required C source automatically.

All managed arguments and allocating expression results use the existing exact root stack. Dictionary keys/values, JSON containers, closure arguments, and exception payloads participate in precise tracing. JSON recursion is limited to 256 levels.

Milestone 2 was the final single-file baseline. Milestone 3 preserves this dynamic native core while adding static whole-program ESM linking. Prototype chains, descriptors, accessors, proxies, classes, symbols, bigint, object primitive coercion, loose equality, async execution, and source evaluation remain outside the supported boundary.
