import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";

export async function ensureOutputPath(
  outputPath: string,
  parent: string,
): Promise<void> {
  try {
    const info = await stat(outputPath);
    if (info.isDirectory()) throw new Error("output path is a directory");
    await access(outputPath, constants.W_OK);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "output path is a directory"
    )
      throw error;
    const code =
      typeof error === "object" && error && "code" in error
        ? error.code
        : undefined;
    if (code !== "ENOENT") throw error;
  }
  await access(parent, constants.W_OK);
}
