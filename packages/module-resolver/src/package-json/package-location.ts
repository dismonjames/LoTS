import { existsSync, realpathSync } from "node:fs";
import { dirname, join, parse, resolve } from "node:path";

export function packageNameFromSpecifier(
  specifier: string,
): string | undefined {
  if (
    specifier.startsWith(".") ||
    specifier.startsWith("/") ||
    specifier.startsWith("#")
  )
    return undefined;
  const parts = specifier.split("/");
  return parts[0]?.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

export function packageSubpath(specifier: string, packageName: string): string {
  const rest = specifier.slice(packageName.length);
  return rest ? `.${rest}` : ".";
}

export function findInstalledPackage(
  packageName: string,
  importerPath: string,
): string | undefined {
  let directory = dirname(resolve(importerPath));
  const root = parse(directory).root;
  while (true) {
    const candidate = join(directory, "node_modules", packageName);
    if (existsSync(join(candidate, "package.json"))) {
      try {
        return realpathSync(candidate);
      } catch {
        return candidate;
      }
    }
    if (directory === root) return undefined;
    directory = dirname(directory);
  }
}

export function findPackageScope(importerPath: string): string | undefined {
  let directory = dirname(resolve(importerPath));
  const root = parse(directory).root;
  while (true) {
    if (existsSync(join(directory, "package.json"))) return directory;
    if (directory === root) return undefined;
    directory = dirname(directory);
  }
}
