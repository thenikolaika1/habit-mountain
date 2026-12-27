import { test } from "node:test";
import assert from "node:assert/strict";
const KEY="habit-mountain:v1", BACKUP=KEY+":pre-import";
const good={schemaVersion:3,habits:[{id:"read",name:"Чтение & «📚»",type:"numeric",unit:"стр",createdAt:"2026-12-01T12:00:00Z",icon:"📚",color:"#2f9e6e",archived:false}],entries:{read:{"2026-12-01":[2,3]}},meta:{firstAscentStart:"2026-12-01",onboardingCompleted:true,settings:{theme:"light"}}};
let serial=0;
async function fixture(raw=JSON.stringify(good)){
 const map=new Map([["unrelated:important","keep"]]);if(raw!==null)map.set(KEY,raw);
 globalThis.localStorage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k),clear:()=>map.clear()};
 return {map,m:await import("../js/state/storage.js?test="+(++serial))};
}
test("quota and unavailable storage cannot publish unsaved snapshots",async()=>{
 const {m,map}=await fixture(); const state=m.loadState();state.entries.read["2026-12-02"]=10;
 localStorage.setItem=()=>{throw new Error("quota")};
 assert.equal(m.saveState(state),false);assert.deepEqual(m.loadState().entries,good.entries);assert.equal(map.get(KEY),JSON.stringify(good));
});
test("read snapshots cannot mutate authoritative state",async()=>{
 const {m}=await fixture();const d=m.loadState();d.habits[0].name="not persisted";assert.equal(m.loadState().habits[0].name,good.habits[0].name);
});
test("strict import validation rejects corrupt structures and future schema",async()=>{
 const {m}=await fixture();assert.equal(typeof m.validateBackup,"function");
 for(const raw of [null,{}, {...good,meta:undefined}, {...good,schemaVersion:99},{...good,habits:[null]},{...good,habits:[{}]},{...good,entries:[]},{...good,entries:{read:{"2026-02-31":true}}},{...good,entries:{read:{"2026-12-01":[-1]}}},{...good,habits:[{...good.habits[0],id:"__proto__"}]},{...good,habits:[{...good.habits[0],color:'" onload="x'}]}, {...good,habits:[good.habits[0],good.habits[0]]}])assert.throws(()=>m.validateBackup(raw));
 assert.deepEqual(m.validateBackup(good).entries,good.entries);
 const legacy={...good,schemaVersion:2};assert.deepEqual(m.validateBackup(legacy).entries,good.entries);assert.deepEqual(m.validateBackup({...good,schemaVersion:undefined}).entries,good.entries);
});
test("import verifies backup, commits atomically and can restore exact history",async()=>{
 const {m,map}=await fixture();m.loadState();assert.equal(typeof m.importState,"function");const incoming={...good,entries:{read:{"2026-12-02":42}}};
 assert.equal(m.importState(incoming),true);assert.equal(map.get(BACKUP),JSON.stringify(good));assert.deepEqual(m.loadState().entries,incoming.entries);
 assert.equal(m.restoreBackup(),true);assert.deepEqual(m.loadState().entries,good.entries);assert.equal(map.get("unrelated:important"),"keep");
});
test("failed backup or failed primary write does not replace original",async()=>{
 const {m,map}=await fixture();m.loadState();assert.equal(typeof m.importState,"function");const incoming={...good,entries:{read:{"2026-12-02":42}}};
 const set=localStorage.setItem;localStorage.setItem=(k,v)=>{if(k===BACKUP)throw Error("quota");set(k,v)};
 assert.equal(m.importState(incoming),false);assert.equal(map.get(KEY),JSON.stringify(good));
 localStorage.setItem=(k,v)=>{if(k===KEY)throw Error("blocked");set(k,v)};
 assert.equal(m.importState(incoming),false);assert.equal(map.get(KEY),JSON.stringify(good));assert.equal(map.get(BACKUP),JSON.stringify(good));
});
test("corrupted raw storage is not overwritten by later automatic saves",async()=>{
 const {m,map}=await fixture("{bad JSON");const view=m.loadState();view.meta.lastSeenMonth="2026-12";assert.equal(m.saveState(view),false);assert.equal(map.get(KEY),"{bad JSON");assert.equal(m.getStorageStatus().blocked,true);
});
test("a stale tab draft cannot overwrite a newer saved state",async()=>{
 const {m,map}=await fixture();const draft=m.loadState();draft.entries.read["2026-12-02"]=7;
 const next={...good,entries:{read:{"2026-12-01":[2,3],"2026-12-03":8}}};map.set(KEY,JSON.stringify(next));
 assert.equal(m.saveState(draft),false);assert.deepEqual(m.loadState().entries,next.entries);
});
test("reset is scoped to this app, leaves an unrelated key intact",async()=>{
 const {m,map}=await fixture();map.set(BACKUP,JSON.stringify(good));assert.equal(typeof m.resetState,"function");
 assert.equal(m.resetState(),true);assert.equal(map.has(KEY),false);assert.equal(map.has(BACKUP),false);assert.equal(map.get("unrelated:important"),"keep");
});

test("unavailable storage retains last verified snapshot and permits recovery on access return",async()=>{
 const {m,map}=await fixture();const draft=m.loadState();const getter=localStorage.getItem;
 localStorage.getItem=()=>{throw new DOMException("blocked","SecurityError")};
 assert.equal(m.getStorageStatus().blocked,true);assert.deepEqual(m.loadState().entries,good.entries);
 draft.entries.read["2026-12-02"]=5;assert.equal(m.saveState(draft),false);
 localStorage.getItem=getter;assert.equal(m.getStorageStatus().blocked,false);
 assert.deepEqual(m.loadState().entries,good.entries);assert.equal(map.get(KEY),JSON.stringify(good));
});
test("ordinary writes reject malformed values before writing; inherited keys are unsafe",async()=>{
 const {m,map}=await fixture();const draft=m.loadState();draft.entries.read["2026-02-31"]=1;
 assert.equal(m.saveState(draft),false);assert.equal(map.get(KEY),JSON.stringify(good));
 const poisoned={...good,habits:[{...good.habits[0],id:"toString"}]};
 assert.throws(()=>m.validateBackup(poisoned));
 const invalidNumber=m.loadState();invalidNumber.entries.read["2026-12-03"]=Infinity;
 assert.equal(m.saveState(invalidNumber),false);
});
test("failed import restores an older backup when possible",async()=>{
 const {m,map}=await fixture();m.loadState();const older=JSON.stringify({...good,entries:{read:{"2026-12-01":1}}});map.set(BACKUP,older);
 const set=localStorage.setItem;localStorage.setItem=(k,v)=>{if(k===KEY)throw Error("quota");set(k,v)};
 assert.equal(m.importState({...good,entries:{read:{"2026-12-02":2}}}),false);
 assert.equal(map.get(BACKUP),older);assert.equal(map.get(KEY),JSON.stringify(good));
});
test("reset failure preserves active data and restores removed app backup",async()=>{
 const {m,map}=await fixture();map.set(BACKUP,JSON.stringify(good));const remove=localStorage.removeItem;
 localStorage.removeItem=k=>{if(k===KEY)throw Error("blocked");remove(k)};
 assert.equal(m.resetState(),false);assert.equal(map.get(KEY),JSON.stringify(good));assert.equal(map.get(BACKUP),JSON.stringify(good));assert.equal(map.get("unrelated:important"),"keep");
});
