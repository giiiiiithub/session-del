/**
 * dsh-session-del host half: a Typert Remote service named `session-del`
 * with one method, `delete`. Deleting is SOFT: the session's storage
 * directory is moved verbatim into the DSH-home trash
 * (<dshHome>/trash/sessions) and its workspace accounting is cleaned up.
 * Nothing is ever permanently deleted by this plugin.
 *
 * Refusals: a LIVE session (present in ctx.sessions — currently open or
 * running) is rejected with `session-live`; the UI shows the message.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";
import { expectedSessionDir, projectKey, sessionDirName, sessionsRoot, trashRoot } from "./paths.js";
import { moveToTrash } from "./trash.js";

function fail(code, message) {
  return { code, message };
}

/** The wire namespace; also the cordis service key and the client lookup key. */
export const NS = "session-del";

/**
 * Locate the storage directory of a persisted session. Prefers the exact
 * layout path from its header cwd; falls back to a bounded scan of the
 * sessions root for a directory named `session-<encoded id>` (defensive
 * against cwd drift between the header and the layout).
 */
async function locateSessionDir(sessionsRootDir, id, cwd) {
  const encodedName = sessionDirName(id);
  const diagnostics = { expected: null, statError: null, projects: 0, scanError: null, matches: 0 };
  if (cwd !== void 0 && cwd !== null) {
    diagnostics.expected = expectedSessionDir(sessionsRootDir, cwd, id);
    try {
      const st = await (await import("node:fs/promises")).stat(diagnostics.expected);
      if (st.isDirectory()) return { dir: diagnostics.expected, diagnostics };
    } catch (error) {
      diagnostics.statError = error instanceof Error ? error.code + ": " + error.message : String(error);
    }
  }
  let entries;
  try {
    entries = await readdir(sessionsRootDir, { withFileTypes: true });
  } catch (error) {
    diagnostics.scanError = error instanceof Error ? error.code + ": " + error.message : String(error);
    return { dir: void 0, diagnostics };
  }
  for (const project of entries) {
    if (!project.isDirectory()) continue;
    diagnostics.projects++;
    let sessions;
    try {
      sessions = await readdir(join(sessionsRootDir, project.name), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const session of sessions) {
      if (session.isDirectory() && session.name === encodedName) {
        diagnostics.matches++;
        return { dir: join(sessionsRootDir, project.name, session.name), diagnostics };
      }
    }
  }
  return { dir: void 0, diagnostics };
}

export default class SessionDelService extends TypertRemoteService {
  static inject = ["sessions", "sessionPersistence", "workspaceRegistry", "agents"];

  constructor(ctx, config = {}) {
    super(ctx, NS);
    this.config = config;
    ctx.effect(() => () => {
      /* nothing live to release */
    });
  }

  /**
   * Soft-delete one session: move its data directory into the trash and
   * detach it from workspace accounting.
   * @param request - { sessionId: string, title?: string }.
   * @returns { ok: true, value: { deleted: true, trashDir } } | { ok: false, error }.
   */
  async delete(request) {
    const sessionId = request?.sessionId;
    if (typeof sessionId !== "string" || sessionId.length === 0) {
      return { ok: false, error: fail("bad-request", "delete requires a non-empty sessionId") };
    }
    const title = typeof request?.title === "string" && request.title.length > 0 ? request.title : void 0;

    // Refuse ONLY sessions whose agent is actively working. An open-but-idle
    // session is deletable: its buffered events are flushed first (so nothing
    // is lost), then — AFTER the data directory is safely in the trash — it
    // is detached from the live store, which emits session/disposed and lets
    // the browser drop the row via the host session-removed frame.
    const agent = this.ctx.agents?.get?.(sessionId);
    if (agent !== void 0 && agent.status === "running") {
      return {
        ok: false,
        error: fail("agent-running", "该会话的 agent 正在工作中，请等待其完成后再删除")
      };
    }
    const liveSession = this.ctx.sessions?.get?.(sessionId);
    if (liveSession !== void 0) {
      try {
        await this.ctx.sessions.flush(liveSession);
      } catch (error) {
        return {
          ok: false,
          error: fail("flush-failed", `无法保存会话的待写入数据：${error instanceof Error ? error.message : String(error)}`)
        };
      }
    }

    // Resolve the session's persisted directory via its header (cwd + id).
    let metas = [];
    let meta;
    try {
      metas = await this.ctx.sessionPersistence.list();
      meta = metas.find((candidate) => candidate.id === sessionId);
    } catch (error) {
      return {
        ok: false,
        error: fail("persistence-failed", `cannot list sessions: ${error instanceof Error ? error.message : String(error)}`)
      };
    }
    const { dir: sessionDir, diagnostics: locateDiag } = await locateSessionDir(sessionsRoot(), sessionId, meta?.cwd);
    if (sessionDir === void 0) {
      const key = meta?.cwd !== void 0 ? projectKey(meta.cwd) : null;
      return {
        ok: false,
        error: fail("session-not-found", `session "${sessionId}" has no storage directory (root=${sessionsRoot()}, listed=${metas.length}, cwd=${meta?.cwd ?? null}, key=${key}, expected=${locateDiag.expected}, statErr=${locateDiag.statError ?? "none"}, projects=${locateDiag.projects}, scanErr=${locateDiag.scanError ?? "none"}, matches=${locateDiag.matches})`)
      };
    }

    // Move into the trash (verbatim move + manifest; EXDEV falls back to copy).
    const deletedAt = new Date().toISOString();
    let trashDir;
    try {
      trashDir = await moveToTrash(trashRoot(), sessionDir, sessionId, {
        title,
        cwd: meta?.cwd ?? void 0,
        deletedAt
      });
    } catch (error) {
      return {
        ok: false,
        error: fail("move-failed", `cannot move session into trash: ${error instanceof Error ? error.message : String(error)}`)
      };
    }

    // The data is safely in the trash now; detach an open-but-idle session
    // from the live store (flush above already drained its write-behind).
    if (liveSession !== void 0) {
      try {
        const entry = this.ctx.sessions.liveEntryFor(liveSession);
        this.ctx.sessions.detachEntered(entry);
      } catch (error) {
        return {
          ok: false,
          error: fail("detach-failed", `会话已移入回收站，但关闭打开的会话失败：${error instanceof Error ? error.message : String(error)}`)
        };
      }
    }

    // Clean up workspace accounting: detach from every owning workspace and
    // drop the id from the registry-global archive set (when the optional
    // core patch is present — without it, a dead id stays in the set, which
    // is harmless).
    try {
      const registry = this.ctx.workspaceRegistry;
      for (const workspace of registry.list()) {
        if (workspace.sessionIds.includes(sessionId)) {
          await workspace.detachSession(sessionId);
        }
      }
      if (typeof registry.unarchiveSession === "function") {
        await registry.unarchiveSession(sessionId);
      }
    } catch (error) {
      // Accounting cleanup failed after a successful move: report it so the
      // operator knows the trash entry is still recoverable.
      return {
        ok: false,
        error: fail("accounting-failed", `session moved to trash but workspace accounting cleanup failed: ${error instanceof Error ? error.message : String(error)}`)
      };
    }

    return { ok: true, value: { deleted: true, trashDir } };
  }
}
