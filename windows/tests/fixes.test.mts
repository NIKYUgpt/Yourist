import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { ApiError } from '../src/api/client.ts';

function createProviderHarness(client: { dialogMessages: (id: string) => Promise<{ items: unknown[]; total: number }> }) {
  const slots: unknown[] = [];
  let pos = 0;
  const react = {
    createContext: () => ({}),
    createElement: (_: unknown, props: { value: unknown }) => props.value,
    useEffect: (fn: () => void) => {
      slots[pos++] = fn;
    },
    useState(initial: unknown) {
      const i = pos++;
      if (!(i in slots)) slots[i] = initial;
      return [
        slots[i],
        (v: unknown) => {
          slots[i] = typeof v === 'function' ? (v as (prev: unknown) => unknown)(slots[i]) : v;
        },
      ];
    },
    useRef(initial: unknown) {
      return (slots[pos++] ??= { current: initial });
    },
    useMemo(fn: () => unknown) {
      return fn();
    },
    useCallback(fn: unknown, deps: unknown[]) {
      const i = pos++;
      const prev = slots[i] as { fn: unknown; deps: unknown[] } | undefined;
      if (!prev || deps.some((v, j) => v !== prev.deps[j])) {
        slots[i] = { fn, deps };
      }
      return (slots[i] as { fn: unknown }).fn;
    },
  };

  const src = readFileSync('src/state/AppContext.tsx', 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const exp: Record<string, (props: Record<string, unknown>) => Record<string, unknown>> = {};
  const defaults = { useMock: false, apiBaseUrl: 'https://test.invalid', corpusBaseUrl: 'https://test.invalid' };
  const modules: Record<string, unknown> = {
    react,
    '../api/client': {
      YouristApiClient: class {
        constructor() {
          return client;
        }
      },
      ApiError,
    },
    '../api/storage': {
      DEFAULT_SETTINGS: defaults,
      loadSettings: () => defaults,
      loadTokens: async () => null,
      saveSettings: async () => {},
      saveTokens: async () => {},
    },
  };
  new Function('require', 'exports', js)((name: string) => modules[name] ?? {}, exp);
  return {
    render() {
      pos = 0;
      return exp.AppProvider({});
    },
  };
}

function loadIdentityHelpers() {
  const src = readFileSync('src/components/IdentityModal.tsx', 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const exp: {
    getQuestionPrefix: (p: Record<string, unknown> | null) => string;
    buildGroupBindings: (
      groups: Array<{ mentions: Array<{ start: number; end: number; placeholder: string }>; candidates?: string[] }>,
      modeByGroup: Record<number, 'same' | 'different'>,
      chosenCandidateByGroup: Record<number, string>,
      prefix: string,
    ) => Array<{ start: number; end: number; participant: string }>;
  } = {} as never;
  new Function('require', 'exports', js)(() => ({}), exp);
  return exp;
}

test('loadDialogMessages keeps stable reference after updating history (no infinite loop)', async () => {
  const h = createProviderHarness({
    dialogMessages: async () => ({ items: [{ id: 'q1', turn_no: 1, text: 'hi' }], total: 1 }),
  });
  const first = h.render().loadDialogMessages as (id: string) => Promise<unknown[]>;
  await first('d1');
  const second = h.render().loadDialogMessages as (id: string) => Promise<unknown[]>;
  assert.equal(first, second);
});

test('loadDialogMessages drops stale response when a newer request finishes first', async () => {
  let resolveFirst!: (v: { items: unknown[]; total: number }) => void;
  let calls = 0;
  const h = createProviderHarness({
    dialogMessages: () => {
      calls += 1;
      if (calls === 1) {
        return new Promise((r) => {
          resolveFirst = r;
        });
      }
      return Promise.resolve({ items: [{ id: 'fresh', turn_no: 1, text: 'fresh' }], total: 1 });
    },
  });
  const load = h.render().loadDialogMessages as (id: string) => Promise<Array<{ id: string }>>;
  const p1 = load('d1');
  const p2 = load('d1');
  const r2 = await p2;
  resolveFirst({ items: [{ id: 'stale', turn_no: 1, text: 'stale' }], total: 1 });
  const r1 = await p1;
  assert.equal(r2[0].id, 'fresh');
  assert.deepEqual(r1, []);
});

test('409 candidate string is passed into next POST unchanged', () => {
  const { getQuestionPrefix, buildGroupBindings } = loadIdentityHelpers();
  const payload = { kind: 'photo' };
  const prefix = getQuestionPrefix(payload);
  const bindings = buildGroupBindings(
    [
      {
        candidates: ['[ФИО_7]'],
        mentions: [
          { start: 0, end: 2, placeholder: 'X' },
          { start: 4, end: 6, placeholder: 'X' },
        ],
      },
    ],
    { 0: 'same' },
    { 0: '[ФИО_7]' },
    prefix,
  );
  assert.deepEqual(
    bindings.map((b) => b.participant),
    ['[ФИО_7]', '[ФИО_7]'],
  );
});

test('four people remain distinct, retry keeps stable IDs, new question gets fresh IDs', () => {
  const { getQuestionPrefix, buildGroupBindings } = loadIdentityHelpers();
  const mentions = Array.from({ length: 4 }, (_, i) => ({ start: i * 2, end: i * 2 + 1, placeholder: 'X' }));
  const groups = [{ candidates: [], mentions }];

  const q1 = { kind: 'text', text: 'a' };
  const q2 = { kind: 'text', text: 'b' };

  const ids1 = buildGroupBindings(groups, { 0: 'different' }, {}, getQuestionPrefix(q1)).map((b) => b.participant);
  const ids1Retry = buildGroupBindings(groups, { 0: 'different' }, {}, getQuestionPrefix(q1)).map((b) => b.participant);
  const ids2 = buildGroupBindings(groups, { 0: 'different' }, {}, getQuestionPrefix(q2)).map((b) => b.participant);

  assert.equal(new Set(ids1).size, 4);
  assert.deepEqual(ids1Retry, ids1);
  assert.equal(new Set([...ids1, ...ids2]).size, 8);
});

test('Electron main process registers privileged app://yourist origin (not file://)', () => {
  const mainSrc = readFileSync('electron/main.ts', 'utf8');
  assert.match(mainSrc, /registerSchemesAsPrivileged/);
  assert.match(mainSrc, /const APP_SCHEME = 'app'/);
  assert.match(mainSrc, /const APP_HOST = 'yourist'/);
  assert.match(mainSrc, /loadURL\(`\$\{APP_ORIGIN\}\/index\.html`\)/);
  assert.doesNotMatch(mainSrc, /loadFile\(/);
});
