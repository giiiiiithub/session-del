#!/usr/bin/env node
/**
 * dsh-session-del core patcher (idempotent). Reads ./patch-spec.json and
 * applies each step to the physical core files resolved through the
 * "<profile>" node_modules symlinks.
 *
 *   node scripts/patch-core.mjs            apply (real files)
 *   node scripts/patch-core.mjs --dry-run  apply to tmp/ copies and report
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dryRun = process.argv.includes("--dry-run");
const profile = process.env.DSH_PROFILE ?? "web";
const home = process.env.USERPROFILE ?? process.env.HOME;
if (home === void 0) throw new Error("cannot resolve the user home (USERPROFILE/HOME unset)");
// Packages resolve from the shared profiles/node_modules (the per-profile
// node_modules only holds workspace-local plugins); the symlinks there point
// at the physical store files this patcher edits.
const profileNm = join(home, ".dsh", "profiles", "node_modules", "@deepseek-ai");

const FILES = {
  "ui-workspace": { pkg: "dsh-client-ui-workspace", file: "client.js", label: "dsh-client-ui-workspace" },
  "registry": { pkg: "dsh-workspace", file: "index.js", label: "dsh-workspace" }
};

/** Resolve a core package's physical lib file through the profile symlink. */
function resolveTarget(pkg, file) {
  const link = join(profileNm, pkg, "lib", file);
  if (!existsSync(link)) throw new Error('target not found: ' + link + ' (profile "' + profile + '" installed?)');
  return realpathSync(link);
}

const specPath = join(rootDir, "scripts", "patch-spec.json");
const spec = JSON.parse(readFileSync(specPath, "utf8"));

/** Apply one file's steps; verify each anchor matches exactly once. */
function applySteps(text, steps, label) {
  const applied = [];
  const skipped = [];
  for (const s of steps) {
    if (text.includes(s.marker)) {
      skipped.push(s.name);
      continue;
    }
    const count = text.split(s.anchor).length - 1;
    if (count !== 1) {
      throw new Error(label + ' step "' + s.name + '": anchor matched ' + count + ' time(s), expected exactly 1 - patch spec out of sync with the installed bundle');
    }
    text = text.replace(s.anchor, s.replacement);
    if (!text.includes(s.marker)) throw new Error(label + ' step "' + s.name + '": replacement did not produce its marker (no-op replace?)');
    applied.push(s.name);
  }
  return { text, applied, skipped };
}

// group spec steps by file
const byFile = new Map();
for (const s of spec) {
  if (!byFile.has(s.file)) byFile.set(s.file, []);
  byFile.get(s.file).push(s);
}

const work = [];
for (const [key, steps] of byFile) {
  const target = FILES[key];
  if (target === void 0) throw new Error('unknown spec file key "' + key + '"');
  const real = resolveTarget(target.pkg, target.file);
  if (dryRun) {
    const tmpDir = join(rootDir, "tmp", "patch-core-dryrun");
    mkdirSync(tmpDir, { recursive: true });
    const copy = join(tmpDir, key + ".js");
    copyFileSync(real, copy);
    work.push({ label: target.label, file: copy, steps });
  } else {
    work.push({ label: target.label, file: real, steps });
  }
}

if (dryRun) console.log("DRY RUN - patching copies under " + join(rootDir, "tmp", "patch-core-dryrun"));

let anyError = false;
for (const { label, file, steps } of work) {
  try {
    const original = readFileSync(file, "utf8");
    const { text, applied, skipped } = applySteps(original, steps, label);
    writeFileSync(file, text, "utf8");
    const check = spawnSync(process.execPath, ["--check", file], { stdio: "inherit" });
    if (check.status !== 0) {
      anyError = true;
      const detail = check.error !== void 0 ? String(check.error) : "syntax error";
      console.error("[FAIL] " + label + ": patched file fails node --check: " + detail);
    } else {
      console.log("[OK] " + label + ": " + applied.length + " step(s) applied, " + skipped.length + " already present (" + file + ")");
      for (const name of applied) console.log("      + " + name);
      for (const name of skipped) console.log("      = " + name + " (already applied)");
    }
  } catch (error) {
    anyError = true;
    console.error("[FAIL] " + label + ": " + error.message);
  }
}

if (anyError) process.exit(1);
console.log(dryRun ? "DRY RUN complete." : "All patches applied. Restart `dsh web` and hard-refresh the browser.");
