/**
 * Path helpers for locating session storage directories.
 *
 * Mirrors the on-disk layout of dsh-session-persistence-jsonl (which does not
 * export these helpers): sessions live at
 *   <sessionsRoot>/<projectKey(cwd)>/session-<encodeSegment(id)>/
 * where <sessionsRoot> is `<dshHome>/sessions` (row config
 * `root: !!js dshHomePath('sessions')` in dsh-base's cordis.patch.yml).
 * Both encodings are reimplemented here verbatim from the persistence-jsonl
 * format module so a deleted session's directory can be located without
 * touching the persistence backend.
 */
import { join } from "node:path";
import { homedir } from "node:os";

/** Directory name of the DeepSeek Harness home (same as dsh-home-paths). */
export const DSH_HOME_DIR_NAME = ".dsh";

/**
 * Resolve the DSH home directory: \$DSH_HOME, else <home>/.dsh.
 * (dsh-home-paths' resolveDshHome does exactly this; reimplemented here to
 * keep the plugin free of extra host imports.)
 */
export function resolveDshHome() {
  const override = process.env.DSH_HOME;
  if (typeof override === "string" && override.trim() !== "") return override.trim();
  return join(homedir(), DSH_HOME_DIR_NAME);
}

/** The sessions storage root under the DSH home. */
export function sessionsRoot() {
  return join(resolveDshHome(), "sessions");
}

/** The trash root under the DSH home (kept OUTSIDE the sessions root). */
export function trashRoot() {
  return join(resolveDshHome(), "trash", "sessions");
}

/**
 * Escape one string into a single filesystem-safe path segment — the exact
 * algorithm dsh-session-persistence-jsonl uses for session ids (injective
 * over all JS UTF-16 strings; `~XXXX` escapes; "." / ".." special-cased).
 */
export function encodeSegment(raw) {
  if (raw.length === 0) throw new Error("cannot encode an empty path segment");
  if (raw === ".") return "~002E";
  if (raw === "..") return "~002E~002E";
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    const ch = String.fromCharCode(code);
    if (ch !== "~" && /^[A-Za-z0-9._-]$/.test(ch)) out += ch;
    else out += "~" + code.toString(16).toUpperCase().padStart(4, "0");
  }
  return out;
}

/**
 * Human-readable project directory key for a cwd — the exact algorithm
 * dsh-session-persistence-jsonl uses (`--C-dev--` style; separators and
 * drive separators become "-", unsafe code units use ~XXXX escapes).
 */
export function projectKey(cwd) {
  if (cwd.length === 0) throw new Error("cannot encode an empty project path");
  let readable = "";
  let separatorRun = false;
  for (let i = 0; i < cwd.length; i++) {
    const code = cwd.charCodeAt(i);
    const ch = String.fromCharCode(code);
    if (ch === "/" || ch === "\\" || ch === ":") {
      if (!separatorRun) readable += "-";
      separatorRun = true;
    } else if (ch !== "~" && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch;
      separatorRun = false;
    } else {
      readable += "~" + code.toString(16).toUpperCase().padStart(4, "0");
      separatorRun = false;
    }
  }
  return `--${(readable.replace(/^-+/, "") || "root").slice(0, 251)}--`;
}

/**
 * The session directory name for one session id. Session ids already carry
 * the `session-` prefix ("session-<uuid>"), and the persistence backend names
 * the directory exactly `encodeSegment(id)` — no extra prefix is added.
 */
export function sessionDirName(id) {
  return encodeSegment(id);
}

/** The expected absolute session directory for a known cwd + id. */
export function expectedSessionDir(root, cwd, id) {
  const project = cwd === void 0 || cwd === null ? join(root, "_no-cwd") : join(root, projectKey(cwd));
  return join(project, sessionDirName(id));
}
