/* Persistência local e sincronização com revisão otimista. Nenhuma service key. */
(() => {
  'use strict';
  const KEY = 'am07.checklists.shakedown.v1';
  const clone = value => JSON.parse(JSON.stringify(value));
  const fields = ['name', 'responsible', 'notes'];
  const itemFields = ['status', 'note', 'action', 'owner'];
  function merge(base, local, remote) {
    const result = clone(remote);
    const conflicts = [];
    let localChanged = false;
    function field(target, key, b, l, r, path) {
      if ((l ?? '') === (b ?? '')) return;
      localChanged = true;
      if ((r ?? '') !== (b ?? '') && (r ?? '') !== (l ?? '')) conflicts.push(path);
      target[key] = l ?? '';
    }
    fields.forEach(key => field(result,key,base[key],local[key],remote[key],key));
    result.items ||= {};
    for (const id of Object.keys(local.items || {})) {
      result.items[id] ||= {};
      itemFields.forEach(key => field(result.items[id],key,base.items?.[id]?.[key],local.items[id][key],remote.items?.[id]?.[key],`${id}.${key}`));
      if (itemFields.some(key=>(local.items[id][key]??'')!==(base.items?.[id]?.[key]??''))) result.items[id].updatedAt = local.items[id].updatedAt;
    }
    if (localChanged) result.updatedAt = local.updatedAt;
    return { result, conflicts };
  }
  class Store extends EventTarget {
    constructor() {
      super();
      this.entries = Object.create(null);
      this.ready = false;
      this.busy = false;
      this.message = 'Consultando compartilhamento…';
      this.cloudState = 'loading';
      this.storageError = false;
      try {
        const raw = localStorage.getItem(KEY);
        if (raw) {
          const data = JSON.parse(raw);
          if (!data || data.version !== 1 || typeof data.entries !== 'object') throw new Error('Formato local inválido');
          this.entries = Object.assign(Object.create(null),data.entries);
          for (const e of Object.values(this.entries)) e.sharing = false;
        }
      } catch {
        this.storageError = true;
        this.message = 'Não foi possível ler os dados locais. Exporte o trabalho desta sessão antes de fechar.';
      }
    }
    emit() { this.dispatchEvent(new Event('change')); }
    persist() {
      try { localStorage.setItem(KEY,JSON.stringify({version:1,entries:this.entries})); }
      catch { this.storageError = true; }
      this.emit();
    }
    list() { return Object.values(this.entries).sort((a,b)=>b.doc.createdAt.localeCompare(a.doc.createdAt)); }
    get(id) { return Object.hasOwn(this.entries,id) ? this.entries[id] : undefined; }
    async rpc(name, params = {}) {
      const config = window.AM07_CHECKLIST_CLOUD || window.AM07_INVENTORY_CLOUD;
      if (!config?.url || !config?.publishableKey) throw new Error('Supabase não configurado');
      const response = await fetch(new URL(`/rest/v1/rpc/am07_shakedown_${name}`,config.url), {
        method:'POST', headers:{apikey:config.publishableKey,'Content-Type':'application/json'},
        body:JSON.stringify(params), signal:AbortSignal.timeout(12000)
      });
      if (!response.ok) {
        const data = await response.json().catch(()=>({}));
        throw Object.assign(new Error(data.message || `HTTP ${response.status}`),{status:response.status,code:data.code});
      }
      return response.json();
    }
    async connect() {
      if (this.connecting) return;
      this.connecting = true;
      try {
        const docs = await this.rpc('list');
        if (!Array.isArray(docs)) throw new Error('Resposta inválida');
        for (const doc of docs) {
          const entry = this.entries[doc.id];
          if (!entry) this.entries[doc.id] = {doc,base:clone(doc),cloud:true,dirty:false};
          else if (entry.cloud && !entry.dirty && !entry.conflict) { entry.doc = doc; entry.base = clone(doc); }
        }
        this.ready = true;
        this.cloudState = 'saved';
        this.message = 'Supabase conectado · atualização automática';
      } catch (error) {
        this.ready = false;
        this.cloudState = 'error';
        this.message = ['PGRST202','42883'].includes(error.code) ? 'Compartilhamento ainda não ativado. Registros salvos neste navegador.' : 'Sem conexão com o compartilhamento. Registros locais preservados.';
      } finally { this.connecting = false; this.persist(); }
      if (this.ready) await this.flush();
    }
    create(name,responsible) {
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      const doc = {id,name,responsible,notes:'',items:{},createdAt:now,updatedAt:now,revision:0};
      this.entries[id] = {doc,base:clone(doc),cloud:false,dirty:false};
      this.persist();
      return id;
    }
    update(id,change) {
      const e = this.entries[id];
      if (!e || e.conflict) return;
      if (change.item) {
        const {item,field,value} = change;
        e.doc.items[item] ||= {};
        e.doc.items[item][field] = value;
        e.doc.items[item].updatedAt = new Date().toISOString();
      } else e.doc[change.field] = change.value;
      e.doc.updatedAt = new Date().toISOString();
      e.dirty = e.cloud;
      e.generation = (e.generation || 0) + 1;
      this.persist();
      clearTimeout(this.timer);
      this.timer = setTimeout(()=>this.flush(),700);
    }
    async share(id) {
      const e = this.entries[id];
      if (!e || e.cloud || e.sharing) return;
      e.sharing = true;
      const submitted = clone(e.doc);
      this.emit();
      try {
        const remote = await this.rpc('create',{p_document:submitted});
        e.cloud = true;
        e.base = clone(remote);
        // Uma criação pode já ter sido concluída antes de uma resposta perdida.
        // Mesclar também nesse caso preserva o trabalho feito antes da tentativa.
        const rebased = merge(e.initialBase || submitted,e.doc,remote);
        e.doc = rebased.result;
        e.dirty = true;
        if (rebased.conflicts.length) e.conflict = {remote,fields:rebased.conflicts};
        e.error = e.conflict ? 'Há alterações conflitantes. As duas versões foram preservadas.' : '';
      } catch { e.initialBase ||= submitted; e.error = 'Não foi possível compartilhar. O registro continua salvo neste navegador.'; }
      finally { e.sharing = false; this.persist(); }
      if (e.dirty) await this.flush();
    }
    async flush() {
      if (!this.ready || this.busy) return;
      this.busy = true;
      this.emit();
      try {
        for (const e of Object.values(this.entries)) {
          if (!e.cloud || !e.dirty || e.conflict) continue;
          // Um ciclo por registro; edições durante a requisição ficam na fila.
          const submitted = clone(e.doc), base = clone(e.base), generation = e.generation || 0;
          try {
            const remote = await this.rpc('write',{p_id:submitted.id,p_revision:base.revision,p_document:submitted});
            e.base = clone(remote);
            if ((e.generation || 0) === generation) { e.doc = remote; e.dirty = false; }
            else { e.doc = merge(submitted,e.doc,remote).result; e.dirty = true; }
            e.error = '';
          } catch (error) {
            if (error.status === 409 || error.code === '40001') {
              try {
                const remote = await this.rpc('read',{p_id:e.doc.id});
                const rebased = merge(base,e.doc,remote);
                if (rebased.conflicts.length) {
                  e.conflict = {remote,fields:rebased.conflicts};
                  e.error = 'Outro dispositivo alterou os mesmos campos. Sua versão foi preservada para comparação.';
                } else { e.doc = rebased.result; e.base = clone(remote); e.error = ''; }
              } catch {
                e.error = 'Falha ao consultar a versão compartilhada. Alterações locais preservadas.';
                this.ready = false; this.cloudState = 'error';
              }
            } else { e.error = 'Alterações aguardam conexão. Sua cópia local está preservada.'; this.ready = false; this.cloudState = 'error'; }
          }
          this.persist();
        }
      } finally { this.busy = false; this.emit(); }
      if (this.ready && Object.values(this.entries).some(e=>e.dirty && !e.conflict)) {
        clearTimeout(this.timer); this.timer = setTimeout(()=>this.flush(),500);
      }
    }
    async refresh(id) {
      if (!this.ready || this.busy) return;
      const e = this.entries[id];
      if (!e?.cloud || e.conflict) return;
      if (e.dirty) return this.flush();
      try {
        const remote = await this.rpc('read',{p_id:id});
        // O usuário pode ter digitado enquanto a leitura estava em andamento.
        if (!e.dirty && !this.busy) { e.doc = remote; e.base = clone(remote); e.error = ''; this.persist(); }
      } catch { e.error = 'Não foi possível atualizar. Cópia local preservada.'; this.ready = false; this.persist(); }
    }
    resolve(id,keepCopy) {
      const e = this.entries[id];
      if (!e?.conflict) return;
      let copyId;
      if (keepCopy) {
        copyId = this.create(`${e.doc.name} — cópia local`,e.doc.responsible);
        this.entries[copyId].doc.items = clone(e.doc.items);
        this.entries[copyId].doc.notes = e.doc.notes;
      }
      e.doc = e.conflict.remote; e.base = clone(e.doc); e.dirty = false; e.conflict = null; e.error = '';
      this.persist();
      return copyId;
    }
  }
  window.AM07ShakedownStore = Store;
  window.AM07ShakedownMerge = merge;
})();
