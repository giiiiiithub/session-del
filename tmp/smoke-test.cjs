
// Stub harness: evaluate the patched bundle exactly like the browser would.
const fs = require('node:fs');
const vm = require('node:vm');

let registered = null;
const sandbox = {
  window: { __ModuleLoader__: { load: (handoff) => { registered = handoff; } } },
  document: undefined,
  console,
  TextEncoder,
  TextDecoder,
  btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
  atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  AbortController,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
const code = fs.readFileSync(process.argv[2], 'utf8');
vm.runInContext(code, sandbox, { filename: 'ui-workspace-client.js' });

if (!registered) throw new Error('bundle did not register via __ModuleLoader__.load');
if (registered.id !== '@deepseek-ai/dsh-client-ui-workspace') throw new Error('wrong module id: ' + registered.id);

// Materialize with stub require: react, jsx-runtime, primitives, clsx...
const stubs = new Proxy({}, { get: (t, k) => (t[k] ??= {}) });
const requireStub = (spec) => {
  if (spec === 'react/jsx-runtime') return { jsx: (t, p) => ({ t, p }), jsxs: (t, p) => ({ t, p }), Fragment: Symbol('Fragment') };
  return stubs[spec];
};
const moduleExports = registered.factory(requireStub);
if (typeof moduleExports.apply !== 'function') throw new Error('apply missing');
if (!Array.isArray(moduleExports.inject)) throw new Error('inject missing');
console.log('module id:', registered.id);
console.log('inject:', JSON.stringify(moduleExports.inject));
console.log('has apply:', typeof moduleExports.apply === 'function');
// The bundle source must contain our key markers:
const markers = [
  'id: "delete"',
  'label: t("menu.deleteSession")',
  'onDelete(node.id, row.title)',
  'deleteSession: async (sessionId, title) => {',
  'namespaces?.get("session-del")',
  'open: sessionDeleteTarget !== null',
  'confirmSessionDelete',
  'ctx.sessions.refresh(), ctx.workspaces.refresh()',
  '"remote"',
  '"menu.deleteSession": "删除"',
  '"menu.deleteSession": "Delete"'
];
for (const m of markers) {
  if (!code.includes(m)) throw new Error('marker missing from bundle: ' + m);
}
console.log('all ' + markers.length + ' content markers present');
console.log('SMOKE TEST PASSED');
