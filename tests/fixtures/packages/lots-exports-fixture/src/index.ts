import { internal } from "#internal";

export function fixtureValue(): string {
  // The fixture's #imports alias is resolved by the module-resolver tests.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return
  return internal;
}
