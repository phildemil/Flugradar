// Prüft den Code, bevor er läuft: Tippfehler und undefinierte Namen (ESLint), toter Code, Schlüssel im Projekt. Aufruf: npm run stil
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { ESLint } from 'eslint';
import globals from 'globals';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

const F = [], lies = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const regeln = { 'no-undef': 'error', 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }], 'no-redeclare': 'error', 'no-dupe-keys': 'error', 'no-dupe-args': 'error', 'no-dupe-else-if': 'error', 'no-duplicate-case': 'error', 'no-unreachable': 'error', 'no-self-assign': 'error', 'no-self-compare': 'error', 'use-isnan': 'error', 'valid-typeof': 'error', 'no-const-assign': 'error', 'no-func-assign': 'error', 'no-unsafe-negation': 'error', 'no-loss-of-precision': 'error', 'no-async-promise-executor': 'error', 'no-shadow-restricted-names': 'error', 'no-eval': 'error', 'no-implied-eval': 'error', 'array-callback-return': 'error', 'no-sparse-arrays': 'error', 'no-comma-dangle': 'off' };
delete regeln['no-comma-dangle'];
async function stil(name, text, art, glob, nur) {
  const e = new ESLint({ overrideConfigFile: true, overrideConfig: [{ files: ['**/*.js'], languageOptions: { sourceType: art, ecmaVersion: 2024, globals: glob }, rules: regeln }] });
  for (const m of (await e.lintText(text, { filePath: 'x.js' }))[0].messages) if (!(nur && m.ruleId === 'no-unused-vars' && !nur.has((/'(\w+)'/.exec(m.message) || [])[1]))) F.push(`${name}:${m.line}: ${m.message}`);
}
// Funktionen und Konstanten, die vom Startcode aus nie erreicht werden
const UNBENUTZT = {}, eigen = f => new Set([...lies(f).matchAll(/^(?:async )?function (\w+)|^(?:const|let) (\w+)/gm)].map(m => m[1] || m[2]));
function tot(name, text, art, nur) {
  let B = acorn.parse(text, { ecmaVersion: 2024, sourceType: art }).body; while (B.length <= 3 && B.some(n => n.type === 'BlockStatement')) B = B.find(n => n.type === 'BlockStatement').body;
  const D = new Map(), wurzel = [], namen = (p, o = []) => { if (!p) return o; if (p.type === 'Identifier') o.push(p.name); else if (p.type === 'ObjectPattern') p.properties.forEach(q => namen(q.value || q.argument, o)); else if (p.type === 'ArrayPattern') p.elements.forEach(q => namen(q, o)); else if (p.type === 'AssignmentPattern') namen(p.left, o); return o; };
  for (const n0 of B) {
    const n = n0.type.startsWith('Export') && n0.declaration ? n0.declaration : n0;
    if (n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') { D.set(n.id.name, n); if (n0 !== n) wurzel.push(n); }
    else if (n.type === 'VariableDeclaration') for (const d of n.declarations) { for (const x of namen(d.id)) D.set(x, d); if (d.init && !/Function|Arrow|Literal/.test(d.init.type)) wurzel.push(d.init); } else wurzel.push(n);
  }
  const ruft = n => { const o = new Set(); walk.full(n, q => { if (q.type === 'Identifier' && D.has(q.name)) o.add(q.name); }); return o; }, da = new Set(), q = wurzel.flatMap(w => [...ruft(w)]);
  while (q.length) { const x = q.pop(); if (da.has(x)) continue; da.add(x); q.push(...ruft(D.get(x))); }
  for (const k of D.keys()) if (!da.has(k)) { if (nur && !nur.has(k)) (UNBENUTZT[k] = UNBENUTZT[k] || []).push(name); else F.push(`${name}: ${k} wird nirgends benutzt`); }
}

const teil = a => '{\n' + ['src/kern.js', 'src/radar.js', 'src/logik.js', 'src/lage.js', a, 'src/start.js'].map(lies).join('') + 'GNAH;\n}', seite = teil('src/ansicht.js'), gelb = teil('src/gelb/gelb.js'), server = lies('worker/worker.js'), tests = ['tests/server.test.mjs', 'tests/samstag.mjs', 'tests/pruefen.mjs'];
await stil('Seite', seite, 'script', { ...globals.browser, GNAH: 'readonly' }); tot('Seite', seite, 'script', eigen('src/ansicht.js'));
await stil('Gelb', gelb, 'script', { ...globals.browser, GNAH: 'readonly' }, eigen('src/gelb/gelb.js')); tot('Gelb', gelb, 'script', eigen('src/gelb/gelb.js'));
for (const [k, L] of Object.entries(UNBENUTZT)) if (L.length > 1) F.push(`${k} wird in keiner Ansicht benutzt`);   // gemeinsame Teile dürfen in einer Ansicht fehlen
await stil('Server', server, 'module', { ...globals.serviceworker, AbortSignal: 'readonly', HTMLRewriter: 'readonly' }); tot('Server', server, 'module');
await stil('sw.js', lies('sw.js'), 'script', globals.serviceworker);
for (const t of tests.slice(0, 1)) await stil(t, lies(t), 'module', globals.node);

// Kein Schlüssel und keine interne Adresse darf je ins öffentliche Projekt
const geheim = [/gh[pousr]_[A-Za-z0-9]{30,}/, /github_pat_[A-Za-z0-9_]{30,}/, /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY/, /(?:api[_-]?key|secret|token|passwor[dt])\s*[:=]\s*['"][A-Za-z0-9_-]{16,}['"]/i];
for (const f of execSync('git ls-files', { cwd: new URL('..', import.meta.url) }).toString().trim().split('\n')) {
  if (/\.(woff2|png)$|package-lock/.test(f) || !fs.existsSync(new URL('../' + f, import.meta.url))) continue; const t = lies(f);
  for (const g of geheim) if (g.test(t)) F.push(`${f}: sieht nach einem Schlüssel aus (${String(g).slice(0, 30)} …)`);
}
console.log(F.length ? F.join('\n') + `\n${F.length} Funde` : 'Code sauber: keine Tippfehler, kein toter Code, keine Schlüssel'); process.exit(F.length ? 1 : 0);
