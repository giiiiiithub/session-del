/**
 * Trash semantics for soft-deleted sessions.
 *
 * Layout under the DSH home (kept outside the sessions root so the JSONL
 * persistence scan can never rediscover it):
 *
 *   <dshHome>/trash/sessions/<encodeSegment(id)>-<deletedAtEpochMs>/
 *     session-<encodeSegment(id)>/   <- the original session dir, moved verbatim
 *     trash.json                     <- manifest (enables a future v2 restore)
 */
import { mkdir, readFile, rename as fsRename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { encodeSegment } from "./paths.js";

/** Manifest format version written by this build. */
export const TRASH_MANIFEST_VERSION = 1;

/** One soft-deleted session's manifest. */
export function trashManifest({ sessionId, title, cwd, originalDir, deletedAt }) {
  return {
    version: TRASH_MANIFEST_VERSION,
    sessionId,
    ...(title !== void 0 && title !== null ? { title } : {}),
    ...(cwd !== void 0 && cwd !== null ? { cwd } : {}),
    originalDir,
    deletedAt
  };
}

/** The trash entry directory for one delete operation. */
export function trashEntryDir(root, sessionId, deletedAtEpochMs) {
  return join(root, `${encodeSegment(sessionId)}-${deletedAtEpochMs}`);
}

/**
 * Move a session directory into the trash. The directory is moved VERBATIM
 * (same name, same contents) into a fresh entry dir, then a manifest is
 * written atomically (temp file + rename).
 *
 * @param trashRoot - trash sessions root (absolute).
 * @param sessionDir - the live session directory to move.
 * @param sessionId - session id (for the entry dir name).
 * @param title - optional display title recorded in the manifest.
 * @param cwd - optional original project directory recorded in the manifest.
 * @param deletedAt - ISO timestamp recorded in the manifest.
 * @returns the created trash entry directory (absolute).
 */
export async function moveToTrash(trashRoot, sessionDir, sessionId, { title, cwd, deletedAt }) {
  const epochMs = Date.parse(deletedAt);
  const entryDir = trashEntryDir(trashRoot, sessionId, epochMs);
  const targetSessionDir = join(entryDir, encodeSegment(sessionId));
  await mkdir(entryDir, { recursive: true });
  try {
    await fsRename(sessionDir, targetSessionDir);
  } catch (error) {
    if (error && error.code === "EXDEV") {
      // Cross-device: copy then remove (Windows: DSH_HOME on another drive).
      await copyDir(sessionDir, targetSessionDir);
      await rm(sessionDir, { recursive: true, force: true });
    } else {
      await rm(entryDir, { recursive: true, force: true });
      throw error;
    }
  }
  const manifest = trashManifest({ sessionId, title, cwd, originalDir: sessionDir, deletedAt });
  const manifestPath = join(entryDir, "trash.json");
  const tempPath = manifestPath + ".tmp";
  await writeFile(tempPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  await fsRename(tempPath, manifestPath);
  return entryDir;
}

/** Recursive directory copy (EXDEV fallback). */
async function copyDir(source, target) {
  const fsp = await import("node:fs/promises");
  await mkdir(target, { recursive: true });
  const entries = await fsp.readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    const from = join(source, entry.name);
    const to = join(target, entry.name);
    if (entry.isDirectory()) await copyDir(from, to);
    else if (entry.isFile() || entry.isSymbolicLink()) await fsp.copyFile(from, to);
  }
}

/** Read and validate a trash manifest; returns null for a missing/invalid one. */
export async function readTrashManifest(entryDir) {
  try {
    const parsed = JSON.parse(await readFile(join(entryDir, "trash.json"), "utf8"));
    if (parsed !== null && typeof parsed === "object" && typeof parsed.sessionId === "string" && typeof parsed.originalDir === "string") {
      return parsed;
    }
  } catch {
    /* missing or unparsable */
  }
  return null;
}
