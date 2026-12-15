const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const copy = value=>JSON.parse(JSON.stringify(value));
function setup(saved) {
  const data = new Map(saved || []), timers = [];
  const window = { AM07_INVENTORY_CLOUD:{url:'https://test.invalid',publishableKey:'public-test'} };
  const context = {window,EventTarget,Event,URL,AbortSignal,crypto:{randomUUID},
    localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)},
    setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout:()=>{},
    fetch:async()=>{throw new Error('Offline');}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../ferramentas/checklists-store.js'),'utf8'),context);
  return {store:new window.AM07ShakedownStore(),merge:window.AM07ShakedownMerge,context,data,timers};
}
const doc = (items={})=>({id:randomUUID(),name:'Teste',responsible:'HV',notes:'',items,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),revision:1});
const response = value=>({ok:true,json:async()=>copy(value)});

test('seção EV contém 119 códigos únicos e omite somente EV66',()=>{
  const window={}; vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../ferramentas/checklists-data.js'),'utf8'),{window});
  const ids=window.AM07_INSPECTION.flatMap(g=>g.items.map(i=>i.id));
  assert.equal(ids.length,119); assert.equal(new Set(ids).size,119);
  for(let i=1;i<=120;i++) assert.equal(ids.includes('EV'+i),i!==66);
  assert.deepEqual(Object.keys(window.AM07_PROCEDURES).sort(),['acumulador','epi','inversor','regeneracao']);
});
test('salva status, pendência e responsável e recupera ao recarregar',()=>{
  const a=setup(),id=a.store.create('Shakedown','Lucas');
  for(const [field,value] of Object.entries({status:'recheck',action:'Revisar trava',owner:'HV'})) a.store.update(id,{item:'EV38',field,value});
  const b=setup(a.data);
  assert.equal(b.store.get(id).doc.items.EV38.action,'Revisar trava');
  assert.equal(b.store.get(id).doc.items.EV38.status,'recheck');
  assert.equal(b.store.get(id).doc.items.EV38.owner,'HV');
  assert.equal(b.store.get(id).cloud,false);
});
test('sem nuvem conserva registro local e informa indisponibilidade',async()=>{
  const {store}=setup();const id=store.create('Teste','HV');
  await store.connect();assert.equal(store.ready,false);assert.ok(store.get(id));
  assert.match(store.message,/preservados/);
});
test('mescla campos diferentes sem apagar edição remota',()=>{
  const {merge}=setup(),base=doc({EV1:{status:'pendente',note:''}}),local=copy(base),remote=copy(base);
  local.items.EV1.note='Verificar datasheet';remote.items.EV1.status='conforme';remote.revision=2;
  const merged=merge(base,local,remote);
  assert.equal(merged.conflicts.length,0);assert.equal(merged.result.items.EV1.note,'Verificar datasheet');assert.equal(merged.result.items.EV1.status,'conforme');assert.equal(merged.result.revision,2);
});
test('detecta conflito no mesmo campo e aceita valores iguais',()=>{
  const {merge}=setup(),base=doc({EV1:{status:'pendente'}}),local=copy(base),remote=copy(base);
  local.items.EV1.status='conforme';remote.items.EV1.status='recheck';
  assert.equal(merge(base,local,remote).conflicts[0],'EV1.status');
  remote.items.EV1.status='conforme';assert.equal(merge(base,local,remote).conflicts.length,0);
});
test('salvamento bem sucedido adota revisão e horário do servidor',async()=>{
  const {store}=setup(),base=doc();store.entries[base.id]={doc:copy(base),base:copy(base),cloud:true,dirty:false};store.ready=true;
  store.update(base.id,{item:'EV5',field:'status',value:'conforme'});
  store.rpc=async(name,p)=>({...p.p_document,revision:2,updatedAt:'2026-11-25T19:00:00Z'});
  await store.flush();assert.equal(store.get(base.id).doc.revision,2);assert.equal(store.get(base.id).dirty,false);assert.equal(store.get(base.id).doc.updatedAt,'2026-11-25T19:00:00Z');
});
test('edição durante requisição é preservada e permanece pendente',async()=>{
  const {store}=setup(),base=doc();store.entries[base.id]={doc:copy(base),base:copy(base),cloud:true,dirty:false};store.ready=true;
  store.update(base.id,{item:'EV5',field:'status',value:'conforme'});
  let finish;store.rpc=async()=>new Promise(resolve=>finish=resolve);
  const saving=store.flush();store.update(base.id,{item:'EV5',field:'note',value:'Nova observação'});
  finish({...copy(base),items:{EV5:{status:'conforme'}},revision:2});await saving;
  assert.equal(store.get(base.id).doc.items.EV5.note,'Nova observação');assert.equal(store.get(base.id).dirty,true);
});
test('conflito remoto interrompe escrita e preserva as duas versões',async()=>{
  const {store}=setup(),base=doc({EV5:{status:'pendente'}});store.entries[base.id]={doc:copy(base),base:copy(base),cloud:true,dirty:false};store.ready=true;
  store.update(base.id,{item:'EV5',field:'status',value:'conforme'});
  const remote={...copy(base),items:{EV5:{status:'recheck'}},revision:2};
  store.rpc=async name=>{if(name==='write')throw Object.assign(new Error('Conflict'),{status:409});return remote;};
  await store.flush();const entry=store.get(base.id);
  assert.ok(entry.conflict);assert.equal(entry.doc.items.EV5.status,'conforme');assert.equal(entry.conflict.remote.items.EV5.status,'recheck');
  const id=store.resolve(base.id,true);assert.equal(store.get(id).doc.items.EV5.status,'conforme');assert.equal(store.get(base.id).doc.items.EV5.status,'recheck');assert.equal(store.get(id).cloud,false);
});
test('conflito em campos distintos prepara reenvio sem sobrescrever o remoto',async()=>{
  const {store}=setup(),base=doc({EV5:{status:'pendente',note:''}});store.entries[base.id]={doc:copy(base),base:copy(base),cloud:true,dirty:false};store.ready=true;
  store.update(base.id,{item:'EV5',field:'note',value:'Observação local'});
  store.rpc=async name=>{if(name==='write')throw Object.assign(new Error('Conflict'),{status:409});return {...copy(base),items:{EV5:{status:'conforme',note:''}},revision:2};};
  await store.flush();const entry=store.get(base.id);assert.equal(entry.conflict,undefined);assert.equal(entry.doc.items.EV5.note,'Observação local');assert.equal(entry.doc.items.EV5.status,'conforme');assert.equal(entry.dirty,true);assert.equal(entry.base.revision,2);
});
test('falha de rede preserva fila e conteúdo após recarregar',async()=>{
  const a=setup(),base=doc();a.store.entries[base.id]={doc:copy(base),base:copy(base),cloud:true,dirty:false};a.store.ready=true;
  a.store.update(base.id,{item:'EV5',field:'note',value:'Pendente offline'});a.store.rpc=async()=>{throw new Error('Offline');};
  await a.store.flush();const b=setup(a.data);assert.equal(b.store.get(base.id).dirty,true);assert.equal(b.store.get(base.id).doc.items.EV5.note,'Pendente offline');
});
test('reconexão não substitui alterações locais pendentes',async()=>{
  const {store,context}=setup(),base=doc();store.entries[base.id]={doc:copy(base),base:copy(base),cloud:true,dirty:true};store.entries[base.id].doc.notes='Rascunho';
  context.fetch=async url=>String(url).endsWith('_list')?response([{...base,notes:'Servidor'}]):Promise.reject(new Error('Offline'));
  await store.connect();assert.equal(store.get(base.id).doc.notes,'Rascunho');
});
test('criação idempotente após timeout conserva novas edições',async()=>{
  const {store}=setup(),id=store.create('Teste','HV');store.ready=true;
  let first=true,created;store.rpc=async(name,p)=>{
    if(name==='create' && first){first=false;created={...copy(p.p_document),revision:1};throw new Error('Resposta perdida');}
    if(name==='create')return copy(created);
    return {...copy(p.p_document),revision:2};
  };
  await store.share(id);store.update(id,{item:'EV5',field:'note',value:'Depois do timeout'});await store.share(id);
  assert.equal(store.get(id).cloud,true);assert.equal(store.get(id).doc.items.EV5.note,'Depois do timeout');assert.equal(store.get(id).dirty,false);
});
test('recuperação não mantém trava transitória de compartilhamento',()=>{
  const a=setup(),id=a.store.create('Teste','HV');a.store.get(id).sharing=true;a.store.persist();const b=setup(a.data);assert.equal(b.store.get(id).sharing,false);
});
test('erro de armazenamento é exposto e mantém conteúdo na memória',()=>{
  const {store,context}=setup();context.localStorage.setItem=()=>{throw new Error('Quota');};const id=store.create('Teste','HV');
  assert.equal(store.storageError,true);assert.ok(store.get(id));
});
test('falha na leitura após conflito não perde a fila nem gera rejeição solta',async()=>{
  const {store}=setup(),base=doc();store.entries[base.id]={doc:copy(base),base:copy(base),cloud:true,dirty:false};store.ready=true;
  store.update(base.id,{item:'EV5',field:'note',value:'Guardar'});
  store.rpc=async name=>{throw Object.assign(new Error(name),{status:name==='write'?409:503});};
  await store.flush();assert.equal(store.ready,false);assert.equal(store.get(base.id).dirty,true);assert.equal(store.get(base.id).doc.items.EV5.note,'Guardar');assert.match(store.get(base.id).error,/preservadas/);
});
