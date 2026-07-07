import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const stateDir = resolve(rootDir, ".booking-cli");
const latestPath = resolve(stateDir, "latest.json");

export async function saveSession(session) {
  await mkdir(stateDir, { recursive: true });
  const payload = {
    version: 1,
    ...session,
    updatedAt: new Date().toISOString(),
  };
  await writeFile(latestPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return payload;
}

export async function loadSession() {
  try {
    return JSON.parse(await readFile(latestPath, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

export async function clearSession() {
  await rm(latestPath, { force: true });
}

export function sessionPath() {
  return latestPath;
}
