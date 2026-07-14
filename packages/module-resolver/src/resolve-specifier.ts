import { realpathSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import ts from "typescript";
import type { ResolutionResult, SourceKind } from "./types.js";
import { describePackage } from "./package-json/describe-package.js";

const supported = new Map<string, SourceKind>([
  [".ts", "ts"],
  [".mts", "mts"],
  [".js", "js"],
  [".mjs", "mjs"],
  [".d.ts", "declaration"],
  [".d.mts", "declaration"],
]);
export class OfficialModuleResolver {
  private readonly cache: ts.ModuleResolutionCache;
  constructor(
    readonly options: ts.CompilerOptions,
    readonly debug = false,
  ) {
    this.cache = ts.createModuleResolutionCache(
      process.cwd(),
      (path) => path,
      options,
    );
  }
  resolve(specifier: string, importerPath: string): ResolutionResult {
    let packageMetadata: Partial<ResolutionResult>;
    try {
      packageMetadata = describePackage(specifier, importerPath, this.options);
    } catch (error) {
      return {
        specifier,
        importerPath,
        diagnostic: `invalid package.json: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    const resolved = ts.resolveModuleName(
      specifier,
      importerPath,
      this.options,
      ts.sys,
      this.cache,
    ).resolvedModule;
    if (packageMetadata.packageType === "commonjs")
      return {
        specifier,
        importerPath,
        ...packageMetadata,
        diagnostic: `CommonJS runtime is not supported: ${specifier}`,
      };
    if (!resolved)
      return {
        specifier,
        importerPath,
        ...packageMetadata,
        diagnostic:
          packageMetadata.packageDiagnostic ?? `module not found: ${specifier}`,
      };
    const declarationResolution =
      resolved.resolvedFileName.endsWith(".d.ts") ||
      resolved.resolvedFileName.endsWith(".d.mts");
    const path = resolve(
      declarationResolution && packageMetadata.runtimeTargetPath
        ? packageMetadata.runtimeTargetPath
        : resolved.resolvedFileName,
    );
    const extension = path.endsWith(".d.mts")
      ? ".d.mts"
      : path.endsWith(".d.ts")
        ? ".d.ts"
        : extname(path);
    const sourceKind = supported.get(extension);
    if (!sourceKind)
      return {
        specifier,
        importerPath,
        ...packageMetadata,
        resolvedPath: path,
        diagnostic: `unsupported source extension: ${extension}`,
      };
    let canonicalPath = path;
    try {
      canonicalPath = realpathSync(path);
    } catch {
      /* resolution diagnostic owns missing files */
    }
    return {
      specifier,
      importerPath,
      ...packageMetadata,
      ...(declarationResolution
        ? { typeDeclarationPath: resolve(resolved.resolvedFileName) }
        : {}),
      resolvedPath: path,
      canonicalPath,
      sourceKind,
    };
  }
}

export function compilerOptions(entry: string): ts.CompilerOptions {
  const configPath = ts.findConfigFile(dirname(resolve(entry)), (path) =>
    ts.sys.fileExists(path),
  );
  if (configPath) {
    const loaded = ts.readConfigFile(configPath, (path) =>
      ts.sys.readFile(path),
    );
    if (!loaded.error) {
      const parsed = ts.parseJsonConfigFileContent(
        loaded.config,
        ts.sys,
        dirname(configPath),
      );
      return {
        ...parsed.options,
        noEmit: true,
        allowJs: true,
        checkJs: true,
        customConditions: ["lots", ...(parsed.options.customConditions ?? [])],
      };
    }
  }
  return {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    allowJs: true,
    checkJs: true,
    noEmit: true,
    customConditions: ["lots"],
  };
}
