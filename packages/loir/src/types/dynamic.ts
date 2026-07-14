export interface LoAnyType {
  kind: "any";
}

export interface LoUnknownType {
  kind: "unknown";
}

export interface LoUnionType<T> {
  kind: "union";
  members: T[];
}

export const ANY_TYPE: LoAnyType = { kind: "any" };
export const UNKNOWN_TYPE: LoUnknownType = { kind: "unknown" };
