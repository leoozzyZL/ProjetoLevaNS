import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
const compiled=ts.transpileModule(await readFile(new URL('./tabAuthStorage.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
const {createTabAuthStorage}=await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const url='https://example-project.supabase.co';
const key='sb-example-project-auth-token';
const store=()=>{const items=new Map();return {getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,v),removeItem:k=>items.delete(k)};};
test('signing in or out in a second tab never replaces the first tab session',()=>{
 const shared=store(),a=createTabAuthStorage(url,store(),shared,'tab-a'),b=createTabAuthStorage(url,store(),shared,'tab-b');
 a.storage.setItem(a.storageKey,'driver-session');b.storage.setItem(b.storageKey,'passenger-session');
 assert.equal(a.storage.getItem(a.storageKey),'driver-session');assert.equal(b.storage.getItem(b.storageKey),'passenger-session');
 assert.notEqual(a.storageKey,b.storageKey);
 b.storage.removeItem(b.storageKey);assert.equal(a.storage.getItem(a.storageKey),'driver-session');assert.equal(b.storage.getItem(b.storageKey),null);
 assert.equal(shared.getItem(key),null);
});
test('reload preserves the session and PKCE verifier while changing the broadcast channel',()=>{
 const session=store(),shared=store();const a=createTabAuthStorage(url,session,shared,'before-reload');
 a.storage.setItem(a.storageKey,'driver-session');a.storage.setItem(a.storageKey+'-code-verifier','verifier');
 const b=createTabAuthStorage(url,session,shared,'after-reload');assert.notEqual(a.storageKey,b.storageKey);
 assert.equal(b.storage.getItem(b.storageKey),'driver-session');assert.equal(b.storage.getItem(b.storageKey+'-code-verifier'),'verifier');
});
test('an existing shared login migrates once, without importing it into new tabs or after logout',()=>{
 const shared=store();shared.setItem(key,'legacy-session');shared.setItem('unrelated','keep');
 const session=store(),first=createTabAuthStorage(url,session,shared,'first');
 assert.equal(first.storage.getItem(first.storageKey),'legacy-session');assert.equal(shared.getItem(key),null);assert.equal(shared.getItem('unrelated'),'keep');
 const second=createTabAuthStorage(url,store(),shared,'second');assert.equal(second.storage.getItem(second.storageKey),null);
 first.storage.removeItem(first.storageKey);shared.setItem(key,'old-page-wrote-again');
 const reload=createTabAuthStorage(url,session,shared,'reload');assert.equal(reload.storage.getItem(reload.storageKey),null);
});
test('duplicated tab storage keeps separate authentication event channels',()=>{
 const source=store();const a=createTabAuthStorage(url,source,store(),'original');a.storage.setItem(a.storageKey,'driver-session');
 const cloned=store();cloned.setItem(key,source.getItem(key));cloned.setItem(key+':tab-migrated','1');
 const b=createTabAuthStorage(url,cloned,store(),'duplicate');b.storage.setItem(b.storageKey,'passenger-session');
 assert.notEqual(a.storageKey,b.storageKey);assert.equal(a.storage.getItem(a.storageKey),'driver-session');
});
test('blocked storage does not crash login or resurrect a signed-out session',()=>{
 const blocked={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');},removeItem(){throw Error('blocked');}};
 const a=createTabAuthStorage(url,blocked,blocked,'restricted');a.storage.setItem(a.storageKey,'session');assert.equal(a.storage.getItem(a.storageKey),'session');
 a.storage.removeItem(a.storageKey);assert.equal(a.storage.getItem(a.storageKey),null);
});
