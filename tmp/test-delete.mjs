// Simulate the host calling SessionDelService.delete() across all paths.
// Uses a scratch DSH_HOME so real user data is never touched.
import { mkdir, writeFile, readdir, rm, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import SessionDelService from "file:///C:/Users/jcg/.dsh/profiles/web/node_modules/dsh-session-del/lib/index.js";
import { projectKey, sessionDirName } from "../lib/paths.js";

const home = join(tmpdir(), "sd-host-test-" + Date.now());
process.env.DSH_HOME = home;

// ── fake cordis context (only what Service + our code touch) ──
function makeCtx(overrides) {
  const calls = { flush: 0, detach: 0, unarchive: 0, detachSession: 0 };
  const ctx = {
    calls,
    reflect: { provide: () => {} },
    effect: () => () => {},
    on: () => () => {},
    agents: { get: () => overrides.agent },
    sessions: {
      get: () => overrides.live,
      flush: async () => { calls.flush++; },
      liveEntryFor: () => ({}),
      detachEntered: () => { calls.detach++; }
    },
    sessionPersistence: {
      list: async () => overrides.metas
    },
    workspaceRegistry: {
      list: () => overrides.workspaces,
      unarchiveSession: async () => { calls.unarchive++; }
    }
  };
  return ctx;
}

const ID = "session-11111111-2222-4333-8444-555555555555";
const cwd = "C:\\fake\\project";

async function makeSessionDir() {
  const dir = join(home, "sessions", projectKey(cwd), sessionDirName(ID));
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "session.jsonl.zstd"), "fake", "utf8");
  return dir;
}

function metaFor() {
  return { id: ID, cwd, version: 0, createdAt: 1, delegationDepth: 0 };
}

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log("[PASS] " + name);
  else { failures++; console.log("[FAIL] " + name + (detail !== void 0 ? " — " + detail : "")); }
}

// ── 1) cold session delete ──
{
  const dir = await makeSessionDir();
  const ctx = makeCtx({ agent: void 0, live: void 0, metas: [metaFor()], workspaces: [] });
  const svc = new SessionDelService(ctx);
  const res = await svc.delete({ sessionId: ID, title: "测试" });
  check("cold: ok", res.ok === true, JSON.stringify(res));
  check("cold: original gone", !(await stat(dir).then(() => true).catch(() => false)));
  const trash = await readdir(join(home, "trash", "sessions"));
  check("cold: trash entry exists", trash.length === 1 && trash[0].startsWith(ID));
  const entryDir = join(home, "trash", "sessions", trash[0]);
  const manifest = JSON.parse(await readFile(join(entryDir, "trash.json"), "utf8"));
  check("cold: manifest title", manifest.title === "测试");
  check("cold: manifest originalDir", manifest.originalDir === dir);
  check("cold: no detach (not live)", ctx.calls.detach === 0);
}

// ── 2) live idle session delete (flush + detach AFTER move) ──
{
  const dir = await makeSessionDir();
  const ctx = makeCtx({ agent: { status: "idle" }, live: {}, metas: [metaFor()], workspaces: [] });
  const svc = new SessionDelService(ctx);
  const res = await svc.delete({ sessionId: ID });
  check("live-idle: ok", res.ok === true, JSON.stringify(res));
  check("live-idle: flushed", ctx.calls.flush === 1);
  check("live-idle: detached", ctx.calls.detach === 1);
  check("live-idle: original gone", !(await stat(dir).then(() => true).catch(() => false)));
}

// ── 3) agent running → refuse, nothing touched ──
{
  const dir = await makeSessionDir();
  const ctx = makeCtx({ agent: { status: "running" }, live: {}, metas: [metaFor()], workspaces: [] });
  const svc = new SessionDelService(ctx);
  const res = await svc.delete({ sessionId: ID });
  check("running: refused", res.ok === false && res.error.code === "agent-running", JSON.stringify(res));
  check("running: no flush", ctx.calls.flush === 0);
  check("running: no detach", ctx.calls.detach === 0);
  check("running: data intact", await stat(dir).then(() => true).catch(() => false));
}

// ── 4) not found → diagnostics (no ReferenceError) ──
{
  const MISSING = "session-99999999-9999-4999-8999-999999999999";
  const ctx = makeCtx({ agent: void 0, live: void 0, metas: [], workspaces: [] });
  const svc = new SessionDelService(ctx);
  const res = await svc.delete({ sessionId: MISSING });
  check("not-found: error", res.ok === false && res.error.code === "session-not-found");
  check("not-found: diagnostics present", typeof res.error.message === "string" && res.error.message.includes("listed=0") && res.error.message.includes("root="), res.error.message);
}

// ── 5) workspace accounting detach + unarchive ──
{
  const dir = await makeSessionDir();
  const fakeWs = { sessionIds: [ID], detachSession: async () => { ctx.calls.detachSession++; } };
  let ctx;
  ctx = makeCtx({ agent: void 0, live: void 0, metas: [metaFor()], workspaces: [fakeWs] });
  const svc = new SessionDelService(ctx);
  const res = await svc.delete({ sessionId: ID });
  check("accounting: ok", res.ok === true, JSON.stringify(res));
  check("accounting: ws detachSession called", ctx.calls.detachSession === 1);
  check("accounting: unarchive called", ctx.calls.unarchive === 1);
}

await rm(home, { recursive: true, force: true });
console.log(failures === 0 ? "\nALL HOST-LOGIC TESTS PASSED" : "\n" + failures + " TEST(S) FAILED");
process.exit(failures === 0 ? 0 : 1);
