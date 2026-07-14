export type PackageTarget =
  string | null | { readonly [conditionOrSubpath: string]: PackageTarget };

export interface PackageJson {
  path: string;
  name?: string;
  version?: string;
  type?: "module" | "commonjs";
  exports?: PackageTarget;
  imports?: Record<string, PackageTarget>;
  main?: string;
  module?: string;
  types?: string;
  typings?: string;
  sideEffects?: boolean | string[];
}

export interface SelectedPackageTarget {
  target?: string;
  condition?: string;
  blocked: boolean;
  diagnostic?: string;
}
