# Source layout and boundaries

- `packages/cli`: argument parsing, commands, doctor, and user-facing output only.
- `packages/compiler`: public build/check/run orchestration and temporary/toolchain handling.
- `packages/frontend`: official TypeScript adapter, semantic validation, capture/type analysis, and LoIR lowering.
- `packages/module-resolver`: tsconfig parsing, official resolution, package location, validated package JSON, target and condition selection.
- `packages/module-graph`: graph discovery, export/link identity, SCCs, evaluation metadata, TDZ readers, source linking, and shaking reports.
- `packages/loir`: TypeScript-independent types, statements, expressions, module metadata, and validation.
- `packages/backend-c`: deterministic C emission, root/runtime calls, feature discovery, and native compiler invocation.
- `runtime/core`: TypeScript runtime ABI/feature dependency descriptions.
- `runtime/platform`: narrow C11 heap, GC, strings, arrays, objects, closures, exceptions, dynamic values, and JSON.

Packages import each other only through public `@lots/*` exports. The architecture audit rejects deep `packages/*/src` and CLI-compiler imports, frontend/backend inversions, TypeScript APIs in LoIR, Bun usage, and source-local artifacts.

All TypeScript output and build info lives in ignored `.build/packages` and `.build/tsbuildinfo`; native test output uses ignored temporary locations. Source packages never receive `dist`, emitted JavaScript, or `tsconfig.tsbuildinfo`. Future publishing can copy `.build/packages/<package>` into staging directories.

Enforced limits are index barrels 100 lines, lowerer/emitter orchestrators 200, TypeScript 350, C/test 400, and headers 350, with an absolute 500-line ceiling. `npm run audit:source-size` fails violations.
