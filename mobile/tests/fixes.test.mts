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

// Exercise the modal's selection and submit handlers without native views.
let modalModule;
let modalHooks;
function modal(candidates, count, pendingPayload = {kind:'photo'}) {
  const mentions = Array.from({length:count},(_,i)=>({start:i*2,end:i*2+1,placeholder:'X'}));
  const detail = {groups:[{candidates,mentions}],text_sha256:'a'.repeat(64)};
  const src = readFileSync('src/components/IdentityModal.tsx','utf8').split('    <Modal')[0]
    + ' {flatMentions,setGroupSame,setGroupDifferent,handleSubmit}); }';
  const js = ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exp = {};
  let state = {},submitted;
  const hooks = {useEffect:fn=>fn(),useMemo:fn=>fn(),useRef:current=>({current}),
    useState:()=>[state,v=>{state=typeof v==='function'?v(state):v;} ]};
  modalHooks=hooks;
  if (!modalModule) {
    const react=new Proxy({}, {get:(_,key)=>modalHooks[key]});
    new Function('require','exports',js)(n=>n==='react'?react:{useTheme:()=>({})},exp);
    modalModule=exp;
  }
  const render=()=>modalModule.IdentityModal({detail,pendingPayload,onConfirm:v=>{submitted=v;}});
  const ui=render();
  return {ui, submit(){render().handleSubmit();return submitted.bindings.map(b=>b.participant);}};
}
test('409 candidate string goes into the next POST unchanged',()=>{
  const m=modal(['[ФИО_7]'],2);
  assert.equal(m.ui.flatMentions[0].candidates[0].id,'[ФИО_7]');
  m.ui.setGroupSame(0);
  assert.deepEqual(m.submit(),['[ФИО_7]','[ФИО_7]']);
});
test('four people remain distinct, retry is stable, new question gets fresh IDs',()=>{
  const question={kind:'photo'};
  const separate=p=>{const m=modal([],4,p);m.ui.setGroupDifferent(0);return m.submit();};
  const ids=separate(question);
  assert.equal(new Set(ids).size,4);
  assert.deepEqual(separate(question),ids);
  assert.equal(new Set([...ids,...separate({kind:'photo'})]).size,8);
});
const pair=id=>({access_token:id,refresh_token:'refresh'+id});
const base='https://test.invalid';
test('late refresh cannot replace another session or clear it', async()=>{
  for(const status of [200,401]){
    let finish;
    const c=new YouristApiClient({apiBaseUrl:base,fetcher:()=>new Promise(r=>finish=r)});
    c.setTokens(pair('old'));
    const task=c.renew('old');
    c.setTokens(null);c.setTokens(pair('new'));
    finish(Response.json(pair('late'),{status}));
    await task;
    assert.deepEqual(c.getTokens(),pair('new'));
  }
});
test('destination changes invalidate both credentials and reject insecure remotes',()=>{
  const c=new YouristApiClient({apiBaseUrl:base});
  c.setTokens(pair('old'));
  c.setBaseUrls(base,'https://law.invalid');
  assert.equal(c.getTokens(),null);
  assert.throws(()=>c.setBaseUrls('http://other.invalid'));
  assert.throws(()=>c.setBaseUrls('https://x:pass@test.invalid'));
});
test('Web sends binary multipart instead of a React Native descriptor',async()=>{
  for(const kind of ['photo','voice']){
    const c=new YouristApiClient({apiBaseUrl:base,fetcher:async(_,opts)=>{
      const file=opts.body.get('file');
      assert.ok(file instanceof Blob);
      assert.equal(await file.text(),'data');
      return Response.json({ok:true});
    }});
    await c.ask({kind,dialog_id:'d',file:{uri:'data:text/plain,data',name:'test',mimeType:'text/plain'}});
  }
});
test('all pages of dialog list and messages are reachable',async()=>{
  const page=async(offset,limit)=>({items:Array.from({length:Math.min(limit,53-offset)},(_,j)=>({id:String(j+offset),turn_no:j+offset})),total:53});
  const p=provider({listDialogs:page,dialogMessages:(_,o,l)=>page(o,l)});
  await p.render().refreshDialogs();
  assert.equal(p.render().dialogs.length,53);
  assert.equal((await p.render().loadDialogMessages('d')).at(-1).turn_no,52);
});
test('DELETE after refresh reports manual retry and protects against duplicate submits',async()=>{
  let count=0;
  const p=provider({deleteDialog:async()=>{count++;throw Object.assign(new ApiError(401,'expired'),{refreshed:true});}});
  const del=p.render().deleteDialog;
  const results=await Promise.allSettled([del('d'),del('d')]);
  assert.equal(count,1);
  assert.match(results[0].reason.message,/повторите/i);
});
test('offline boot preserves credentials until authoritative rejection',async()=>{
  const saved=[];
  const p=provider({setBaseUrls(){},setTokens(){},me:async()=>{throw new ApiError(0,'offline');}},
    {loadTokens:async()=>pair('saved'),saveTokens:async v=>saved.push(v)});
  p.render();p.mount();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(saved,[]);
  assert.equal(p.render().booting,false);
});
test('deadline covers reading response body', async()=>{
  const c=new YouristApiClient({apiBaseUrl:base,fetcher:async(_,opts)=>({
    ok:true,status:200,text:()=>new Promise((res,rej)=>{
      const timer=setTimeout(()=>res('{}'),80);
      opts.signal.addEventListener('abort',()=>{clearTimeout(timer);rej(opts.signal.reason);});
    }),
  })});
  await assert.rejects(c.request('/demo',{timeoutMs:15}),{status:408});
});
test('raw question must not appear in the dialog list', async()=>{
  const p=provider({createDialog:async()=>({id:'d'}),ask:async()=>({text:'private',id:'1'})});
  await p.render().createDialog();
  await p.render().askQuestion({kind:'text',dialog_id:'d',text:'private'});
  assert.ok(!JSON.stringify(p.render().dialogs).includes('private'));
});
