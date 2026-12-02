import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Private object storage. Local-disk driver for development; swap for S3-compatible storage (private bucket) in production.
// Files are never served by a public URL: every download goes through an authorized route.
const ROOT = process.env.STORAGE_DIR ?? "./.storage";
const KEY = /^[0-9a-f]{64}$/;
// Stored objects live outside the build. Without the turbopackIgnore hint, Turbopack treats the relative default folder as part of the app and
// copies the whole project into the standalone build.
const path = (key: string) => join(/*turbopackIgnore: true*/ ROOT, key);

export async function putObject(key: string, data: Buffer) {
  if (!KEY.test(key)) throw new Error("Invalid object key");
  await mkdir(/*turbopackIgnore: true*/ ROOT, { recursive: true });
  await writeFile(path(key), data, { flag: "wx" });
}
export async function getObject(key: string): Promise<Buffer> {
  if (!KEY.test(key)) throw new Error("Invalid object key");
  return readFile(path(key));
}
/** Removes an object that was written for a change that did not go through (its database row was rolled back). A missing object is fine. */
export async function removeObject(key: string) {
  if (!KEY.test(key)) throw new Error("Invalid object key");
  await rm(path(key), { force: true });
}
