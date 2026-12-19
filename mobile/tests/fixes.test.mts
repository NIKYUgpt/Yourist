import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { YouristApiClient, ApiError } from '../src/api/client.ts';

// Isolate the existing provider's hooks without loading the Expo runtime.
function provider(client, storage = {}) {
  const slots = [];
  let pos = 0;
  const react = {
    createContext: () => ({}), createElement: (_, props) => props.value,
    useEffect: fn => { slots[pos++] = fn; },
    useState(initial) {
      const i = pos++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }];
    },
    useRef(initial) { return slots[pos++] ??= {current:initial}; },
    useMemo(fn) { return fn(); },
    useCallback(fn, deps) {
      const i = pos++;
      if (!slots[i] || deps.some((v,j) => v !== slots[i].deps[j])) slots[i] = {fn,deps};
      return slots[i].fn;
    },
  };
  const src = readFileSync('src/state/AppContext.tsx','utf8');
  const js = ts.transpileModule(src,{compilerOptions:{
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  }}).outputText;
  const exp = {};
  const defaults = {useMock:false,apiBaseUrl:'https://test.invalid',corpusBaseUrl:'https://test.invalid'};
  const modules = {react,'../api/client':{YouristApiClient:class {constructor(){return client;}},ApiError},
    '../api/storage':{DEFAULT_SETTINGS:defaults,loadSettings:async()=>defaults,...storage}};
  new Function('require','exports',js)(name=>modules[name]??{},exp);
  return {render(){pos=0; return exp.AppProvider({});},mount(){slots.find(s=>typeof s==='function')();}};
}

test('a successful history update does not trigger another load effect', async () => {
  const p = provider({dialogMessages:async()=>({items:[],total:0})});
  const first = p.render().loadDialogMessages;
  await first('d');
  assert.equal(first,p.render().loadDialogMessages);
});
