import type { PackageTarget, SelectedPackageTarget } from "./types.js";

const runtimeConditions = ["lots", "import", "node", "default"] as const;

export function selectPackageTarget(
  mapping: PackageTarget,
  subpath: string,
): SelectedPackageTarget {
  const selected = selectSubpath(mapping, subpath);
  if (selected === undefined)
    return {
      blocked: false,
      diagnostic: `package subpath '${subpath}' is not exported`,
    };
  return selectConditions(selected);
}

function selectSubpath(
  mapping: PackageTarget,
  subpath: string,
): PackageTarget | undefined {
  if (typeof mapping === "string" || mapping === null)
    return subpath === "." ? mapping : undefined;
  const keys = Object.keys(mapping);
  if (!keys.some((key) => key.startsWith("."))) return mapping;
  const exact = mapping[subpath];
  if (exact !== undefined) return exact;
  for (const key of keys.sort()) {
    const star = key.indexOf("*");
    if (star < 0) continue;
    const prefix = key.slice(0, star);
    const suffix = key.slice(star + 1);
    if (!subpath.startsWith(prefix) || !subpath.endsWith(suffix)) continue;
    const replacement = subpath.slice(
      prefix.length,
      subpath.length - suffix.length,
    );
    const target = mapping[key];
    if (target !== undefined) return replaceStar(target, replacement);
  }
  return undefined;
}

function replaceStar(
  target: PackageTarget,
  replacement: string,
): PackageTarget {
  if (typeof target === "string") return target.replaceAll("*", replacement);
  if (target === null) return null;
  return Object.fromEntries(
    Object.entries(target).map(([key, value]) => [
      key,
      replaceStar(value, replacement),
    ]),
  );
}

function selectConditions(target: PackageTarget): SelectedPackageTarget {
  if (target === null) return { blocked: true };
  if (typeof target === "string") return validateTarget(target);
  for (const condition of runtimeConditions) {
    const branch = target[condition];
    if (branch === undefined) continue;
    const selected = selectConditions(branch);
    return { ...selected, condition };
  }
  return {
    blocked: false,
    diagnostic: "no supported package export condition",
  };
}

function validateTarget(target: string): SelectedPackageTarget {
  if (!target.startsWith("./"))
    return { blocked: false, diagnostic: `invalid package target '${target}'` };
  const parts = target.slice(2).split("/");
  if (parts.includes("..") || parts.includes("node_modules"))
    return {
      blocked: false,
      diagnostic: `package target escapes package: '${target}'`,
    };
  return { target, blocked: false };
}
