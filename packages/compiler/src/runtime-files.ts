import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RuntimeFeature } from "@lots/backend-c";
import { runtimeSourceNames } from "@lots/runtime-core";

const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));

export function runtimeFiles(features: ReadonlySet<RuntimeFeature>): {
  sources: string[];
  includePaths: string[];
} {
  if (features.size === 0) return { sources: [], includePaths: [] };
  const sourceDirectory = join(repositoryRoot, "runtime", "platform", "src");
  return {
    sources: runtimeSourceNames(features).map((name) =>
      join(sourceDirectory, name),
    ),
    includePaths: [join(repositoryRoot, "runtime", "platform", "include")],
  };
}
