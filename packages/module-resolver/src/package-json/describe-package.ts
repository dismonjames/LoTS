import { join, resolve } from "node:path";
import type { CompilerOptions } from "typescript";
import { loadPackageJson } from "./load-package-json.js";
import {
  findInstalledPackage,
  findPackageScope,
  packageNameFromSpecifier,
  packageSubpath,
} from "./package-location.js";
import { selectPackageTarget } from "./select-package-target.js";
import type { ResolutionResult } from "../types.js";

export function describePackage(
  specifier: string,
  importerPath: string,
  options: CompilerOptions,
): Partial<ResolutionResult> {
  const packageName = packageNameFromSpecifier(specifier);
  const packageRoot = packageName
    ? findInstalledPackage(packageName, importerPath)
    : specifier.startsWith("#")
      ? findPackageScope(importerPath)
      : undefined;
  if (!packageRoot) return {};
  const packageJson = loadPackageJson(join(packageRoot, "package.json"));
  if (!packageJson) return {};
  const subpath = packageName
    ? packageSubpath(specifier, packageName)
    : specifier;
  const mapping = packageName
    ? packageJson.exports
    : packageJson.imports?.[specifier];
  const selection = mapping
    ? selectPackageTarget(mapping, packageName ? subpath : ".")
    : undefined;
  const declaration = packageJson.types ?? packageJson.typings;
  return {
    ...(packageName ? { packageName } : {}),
    packageRoot,
    ...(packageJson.version ? { packageVersion: packageJson.version } : {}),
    ...(packageJson.type ? { packageType: packageJson.type } : {}),
    packageSubpath: subpath,
    ...(selection?.condition ? { selectedCondition: selection.condition } : {}),
    ...(selection?.diagnostic
      ? { packageDiagnostic: selection.diagnostic }
      : {}),
    ...(selection?.blocked
      ? { packageDiagnostic: `package subpath '${subpath}' is blocked` }
      : {}),
    ...(declaration
      ? { typeDeclarationPath: resolve(packageRoot, declaration) }
      : {}),
    ...(selection?.target
      ? { runtimeTargetPath: resolve(packageRoot, selection.target) }
      : {}),
    resolutionConditions: [
      "lots",
      ...(options.customConditions ?? []).filter((item) => item !== "lots"),
      "import",
      "node",
      "default",
    ],
  };
}
