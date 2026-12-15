(() => {
  'use strict';
  const app = document.getElementById('app');
  const procedures = window.AM07_PROCEDURES;
  const groups = window.AM07_INSPECTION;
  const items = groups.flatMap(g=>g.items);
  const store = new window.AM07ShakedownStore();
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const formatDate = value => value ? new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'medium',timeZone:'America/Sao_Paulo'}).format(new Date(value)) : '—';
  const states = {pendente:'Pendente',conforme:'Conforme',recheck:'Recheck',na:'Não se aplica'};
  const runs = {};
  let current = null;
  let activeSession = null;
  let started = false;
  const announce = text => { document.getElementById('announcement').textContent = text; };
  const back = '<div class="toolbar"><a class="back" href="#">← Todos os checklists</a><span class="tag">AM-07 · HIGH VOLTAGE</span></div>';
  function sources(shakedown=false) {
    return `<footer class="source"><p>Referências: folha de inspeção EV FSAE Brasil 2026, revisão 1${shakedown ? ' · seção EV, páginas 11–19' : '; trabalho_seguro_V1, páginas 2–7; esquema da equipe'}.</p><p>${shakedown ? 'Resumo de trabalho interno. As demais inspeções da folha SAE (chassi, carroceria, piloto e testes gerais) não estão incluídas. Conferir a folha original e as regras da temporada; em caso de divergência, prevalecem as regras.' : 'O relatório de segurança descreve o sistema anterior (~89 Vcc). As manobras e proteções precisam ser validadas para a configuração atual do AM-07.'}</p></footer>`;
  }
  function home() {
    app.innerHTML = `<header class="hero"><p class="eyebrow">Preparação / inspeção / operação</p><h1>Checklists da elétrica</h1><p class="intro">Escolha o objetivo da atividade. Prepare a equipe, acompanhe as pendências do carro ou siga as etapas do ensaio.</p></header><div class="choice-grid">
      ${[['epi','01','EPIs e preparação','Confira proteções, ferramentas e condições da equipe antes de começar.','Conferência passo a passo'],['shakedown','02','Shakedown','Inspeção elétrica baseada na folha SAE, com rechecks e ações pendentes.','Registros por data · salvamento automático'],['acumulador','03','Ligar acumulador','Da organização da área à conferência do BMS e dos estados de HV.','Procedimento sequencial'],['inversor','04','Ligar inversor e motor','Confira inversor, cabos HV e acumulador antes da liberação do ensaio.','Procedimento sequencial'],['regeneracao','05',procedures.regeneracao.title,'Confira a bancada com torque no EMRAX e regeneração no WEG.','Procedimento sequencial']].map(([id,n,title,description,footer])=>`<a class="choice" href="#${id}"><span class="choice-number">${n} / CHECKLIST</span><h2>${title}</h2><p>${description}</p><span class="choice-footer">${footer}<span aria-hidden="true">↗</span></span></a>`).join('')}</div>`;
  }
  function getRun(id) {
    return runs[id] ||= {stage:0,checks:procedures[id].stages.map(s=>s.items.map(()=>false)),notes:'',startedAt:new Date().toISOString()};
  }
  function stageDone(run,i) { return run.checks[i].every(Boolean); }
  function procedureGuide(title, entries) {
    return `<details class="panel procedure-guide"><summary>${esc(title)}</summary><dl>${entries.map(([heading, detail])=>`<dt>${esc(heading)}</dt><dd>${esc(detail)}</dd>`).join('')}</dl></details>`;
  }
  function procedure(id,focus=false) {
    const data = procedures[id], run = getRun(id), index = run.stage, stage = data.stages[index];
    const count = run.checks.flat().filter(Boolean).length, total = run.checks.flat().length;
    const done = count === total;
    app.innerHTML = `${back}<header data-procedure="${esc(id)}"><p class="eyebrow">${id === 'regeneracao' ? 'Bancada AM-07' : 'Procedimento / conferência da atividade'}</p><h1>${data.title}</h1><p class="intro">${data.description}</p></header>
      ${data.notice ? `<p class="notice danger">${esc(data.notice)}</p>` : id !== 'epi' ? '<p class="notice"><strong>Procedimento em revisão pela equipe de HV.</strong> O preenchimento registra a conferência; a liberação operacional depende do procedimento validado e do responsável pelo ensaio. Interrompa em caso de dúvida ou divergência.</p>' : ''}
      ${data.stopGuidance ? procedureGuide('Parada normal e emergência', data.stopGuidance) : ''}
      ${data.limits ? `<dl class="procedure-limits" aria-label="Limites do ensaio">${data.limits.map(([value,label])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>` : ''}
      ${data.questions ? `<details class="panel"><summary>Perguntas para validar a bancada antes de energizar</summary><ul>${data.questions.map(question=>`<li>${esc(question)}</li>`).join('')}</ul></details>` : ''}
      ${data.faults ? procedureGuide('Falhas e parâmetros que devem permanecer inalterados', data.faults) : ''}
      <div class="progress-label"><span>${count} de ${total} itens conferidos</span><span>${Math.round(count/total*100)}%</span></div><progress value="${count}" max="${total}" aria-label="Progresso do checklist"></progress>
      <div class="layout" style="margin-top:24px"><nav class="stage-nav" aria-label="Etapas de ${data.title}">${data.stages.map((s,i)=>`<button type="button" data-stage="${i}" ${i>0 && !run.checks.slice(0,i).every(a=>a.every(Boolean))?'disabled':''} ${i===index?'aria-current="step"':''}><span class="num">${stageDone(run,i)?'✓':i+1}</span>${s.title}</button>`).join('')}<button type="button" data-reset>Iniciar nova conferência</button></nav>
      <div><section class="panel"><p class="eyebrow">Etapa ${index+1} de ${data.stages.length}</p><h2 id="stage-title" tabindex="-1">${stage.title}</h2>
      ${stage.items.map((item,i)=>`<label class="check-row" for="check-${i}"><input id="check-${i}" data-check="${i}" type="checkbox" ${run.checks[index][i]?'checked':''}><span><strong>${esc(item.title)}</strong><small>${esc(item.detail)}</small>${item.code ? `<code class="check-code">${esc(item.code)}</code>` : ''}</span></label>`).join('')}
      <div class="step-actions"><button type="button" data-previous ${index===0?'disabled':''}>← Anterior</button>${index<data.stages.length-1?`<button class="primary" type="button" data-next ${!stageDone(run,index)?'disabled':''}>Próxima etapa →</button>`:`<span class="muted">${done?'Todos os itens conferidos.':'Confira todos os itens para concluir.'}</span>`}</div>
      ${done?'<div class="complete" role="status"><strong>Conferência preenchida.</strong><br>Use as observações para registrar o resultado desta atividade.</div>':''}</section>
      <section class="panel"><label for="run-notes" class="field-label">Observações do ensaio (nesta sessão)</label><textarea id="run-notes" maxlength="4000" placeholder="${esc(data.notesHint || 'Resultado, anomalias e pontos para revisão…')}">${esc(run.notes)}</textarea><small>Início: ${formatDate(run.startedAt)} · As marcações reiniciam ao recarregar a página.</small><div class="actions" style="margin-top:12px"><button type="button" data-export-run>Exportar conferência</button></div></section></div></div>
      ${data.references ? `<footer class="source"><h2>Referências para a revisão da bancada</h2><p>${esc(data.sourceNote)}</p><ul>${data.references.map(([title,url])=>`<li><a href="${esc(url)}">${esc(title)}</a></li>`).join('')}</ul></footer>` : sources()}`;
    if (focus) document.getElementById('stage-title').focus();
  }
  function shakedownIndex() {
    app.innerHTML = `${back}<p class="eyebrow">Inspeção elétrica / folha SAE 2026</p><h1>Shakedown</h1><p class="intro">Um registro para cada encontro ao redor do carro. Marque o que está conforme, peça recheck e deixe claro o que falta resolver.</p>
      <section class="panel"><h2>Iniciar uma inspeção</h2><form id="new-session" class="session-form"><label><span>Nome do shakedown</span><input name="name" maxlength="120" required placeholder="Ex.: AM-07 · preparação para teste" value="Shakedown AM-07 · ${new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeZone:'America/Sao_Paulo'}).format(new Date())}"></label><label><span>Responsável</span><input name="responsible" maxlength="120" required placeholder="Nome do responsável"></label><button class="primary" type="submit">Iniciar shakedown →</button></form><div class="actions" style="margin-top:18px"><span id="cloud-state" class="sync" role="status"></span><button type="button" data-connect>Reconectar</button></div></section>
      <section class="panel"><h2>Inspeções registradas</h2><div id="sessions" class="session-list"></div></section>${sources(true)}`;
    updateIndex();
  }
  function updateIndex() {
    const target = document.getElementById('sessions');
    if (!target) return;
    document.getElementById('cloud-state').textContent = store.message;
    document.getElementById('cloud-state').dataset.state = store.cloudState;
    target.innerHTML = store.list().map(e=>`<a class="button session-link" href="#shakedown/${esc(e.doc.id)}"><span><strong>${esc(e.doc.name)}</strong><small>${esc(e.doc.responsible)} · início ${formatDate(e.doc.createdAt)}<br>Última alteração: ${formatDate(e.doc.updatedAt)}</small></span><span class="tag">${e.conflict?'Conflito':e.cloud?'Compartilhado':'Neste navegador'}</span></a>`).join('') || '<p class="empty">Nenhum shakedown registrado. Inicie a primeira inspeção acima.</p>';
  }
  function rowHTML(item,session) {
    const value = session.items[item.id] || {}, status = value.status || 'pendente';
    return `<article class="inspection-row" data-item="${item.id}" data-status="${esc(status)}"><div class="item-heading"><div><h3><span class="item-code">${item.id}</span>${item.title}</h3><p>${item.detail}</p><span class="item-source">${item.rule} · folha SAE, p. ${item.page}</span></div><label><span class="sr-only">Status de ${item.id}</span><select data-field="status" aria-label="Status de ${item.id}">${Object.entries(states).map(([key,title])=>`<option value="${key}" ${key===status?'selected':''}>${title}</option>`).join('')}</select></label></div>
      <details ${status==='recheck'||value.note||value.action||value.owner?'open':''}><summary>Observações, ação pendente e responsável</summary><div class="row-fields"><label><span>Observações / evidência / justificativa de não aplicável</span><textarea maxlength="4000" data-field="note" aria-label="Observações de ${item.id}" placeholder="Medições, evidências e o que precisa ser revisto…">${esc(value.note)}</textarea></label><label><span>O que falta fazer</span><textarea maxlength="4000" data-field="action" aria-label="Ação pendente de ${item.id}" placeholder="Descreva a correção ou o próximo passo…">${esc(value.action)}</textarea></label><label><span>Responsável pela ação</span><input maxlength="120" data-field="owner" aria-label="Responsável por ${item.id}" value="${esc(value.owner)}" placeholder="Nome ou área"></label></div></details><p class="row-time">${value.updatedAt?'Atualizado em '+formatDate(value.updatedAt):'Ainda não conferido'}</p></article>`;
  }
  function shakedown(id) {
    const entry = store.get(id);
    if (!entry) { app.innerHTML = `${back}<h1>Registro não disponível</h1><p class="muted">Aguarde a conexão ou retorne à lista para selecionar uma inspeção.</p><a class="button" href="#shakedown">Voltar aos shakedowns</a>`; return; }
    const d = entry.doc;
    app.innerHTML = `<div class="toolbar"><a class="back" href="#shakedown">← Inspeções registradas</a><div class="actions"><button type="button" data-export>Exportar registro</button><button type="button" data-print>Imprimir</button></div></div>
      <header class="panel"><p class="eyebrow">Shakedown / inspeção elétrica AM-07</p><h1>${esc(d.name)}</h1><p class="muted">Responsável: ${esc(d.responsible)}</p><div class="meta"><span>Início<strong>${formatDate(d.createdAt)}</strong></span><span>Última alteração<strong id="updated-at">${formatDate(d.updatedAt)}</strong></span><span>Horário<strong>Brasília (UTC−3)</strong></span><span>Registro<strong id="revision"></strong></span></div><div class="actions" style="margin-top:16px"><span id="session-sync" class="sync" role="status"></span><button type="button" data-share>Compartilhar no Supabase</button><button type="button" data-connect>Reconectar</button></div><div id="conflict" class="notice danger" hidden></div><p id="storage-error" class="notice danger" hidden>O navegador não conseguiu salvar a cópia local. Exporte o registro antes de sair.</p></header>
      <p class="notice">${items.length} itens da seção EV da folha SAE fornecida. Os ensaios energizados exigem plano de teste e responsável habilitado. “Conforme” registra a inspeção interna e não substitui aprovação oficial.</p>
      <div class="stats" aria-label="Resumo da inspeção"><div class="stat ok"><b id="count-conforme">0</b><span>Conformes</span></div><div class="stat recheck"><b id="count-recheck">0</b><span>Rechecks</span></div><div class="stat"><b id="count-pendente">0</b><span>Pendentes</span></div><div class="stat"><b id="count-na">0</b><span>Não se aplica</span></div></div>
      <section class="panel"><h2>Visão geral e pendências</h2><label class="field-label" for="session-notes">Notas do shakedown</label><textarea id="session-notes" data-meta="notes" maxlength="4000" placeholder="Objetivo do encontro, pendências gerais e próximos passos…">${esc(d.notes)}</textarea></section>
      <div class="filters"><label><span class="field-label">Buscar item ou pendência</span><input id="search" type="search" placeholder="Código, componente, ação ou responsável…"></label><label><span class="field-label">Grupo</span><select id="group-filter"><option value="">Todos os grupos</option>${groups.map(g=>`<option value="${g.id}">${g.title}</option>`).join('')}</select></label><label><span class="field-label">Status</span><select id="status-filter"><option value="">Todos os status</option>${Object.entries(states).map(([key,title])=>`<option value="${key}">${title}</option>`).join('')}<option value="action">Com ação pendente</option></select></label></div><p id="result-count" class="muted"></p>
      <div id="inspection-list">${groups.map(g=>`<section class="inspection-group" data-group="${g.id}"><h2>${g.title}<small>p. ${g.page}</small></h2>${g.items.map(item=>rowHTML(item,d)).join('')}</section>`).join('')}</div><p id="no-results" class="empty" hidden>Nenhum item encontrado para estes filtros.</p>${sources(true)}`;
    updateSession();
  }
  function updateSession() {
    const e = store.get(activeSession);
    if (!e || !document.getElementById('session-sync')) return;
    const d = e.doc;
    document.getElementById('updated-at').textContent = formatDate(d.updatedAt);
    document.getElementById('revision').textContent = e.cloud ? `Compartilhado · revisão ${d.revision}${e.dirty?' · alterações locais':''}` : 'Salvo neste navegador';
    const sync = document.getElementById('session-sync');
    sync.dataset.state = e.conflict||e.error?'error':e.cloud&&!e.dirty?'saved':'local';
    sync.textContent = e.error || (e.sharing?'Compartilhando…':e.cloud ? e.dirty?'Salvo neste navegador · sincronização pendente':'Sincronizado com o Supabase' : 'Salvo neste navegador · ainda não compartilhado');
    const share = app.querySelector('[data-share]');
    share.hidden = e.cloud; share.disabled = !store.ready || e.sharing;
    document.getElementById('storage-error').hidden = !store.storageError;
    const conflict = document.getElementById('conflict');
    if (e.conflict && conflict.hidden) {
      conflict.innerHTML = `<strong>Conflito de edição</strong><p>Sua versão e a compartilhada foram preservadas. Campos: ${esc(e.conflict.fields.join(', '))}.</p><div class="actions"><button type="button" data-compare>Exportar as duas versões</button><button type="button" data-resolve-copy>Preservar minha versão em novo registro</button><button type="button" data-resolve-remote>Usar versão compartilhada</button></div>`;
    }
    conflict.hidden = !e.conflict;
    for (const control of app.querySelectorAll('[data-field],[data-meta]')) control.disabled = !!e.conflict;
    for (const row of app.querySelectorAll('[data-item]')) {
      const value = d.items[row.dataset.item] || {};
      row.dataset.status = value.status || 'pendente';
      for (const control of row.querySelectorAll('[data-field]')) {
        if (document.activeElement !== control) control.value = value[control.dataset.field] || (control.dataset.field==='status'?'pendente':'');
      }
      row.querySelector('.row-time').textContent = value.updatedAt ? 'Atualizado em '+formatDate(value.updatedAt) : 'Ainda não conferido';
    }
    const notes = document.getElementById('session-notes');
    if (document.activeElement !== notes) notes.value = d.notes || '';
    const counts = {conforme:0,recheck:0,pendente:0,na:0};
    items.forEach(item=>counts[d.items[item.id]?.status||'pendente']++);
    for (const [key,value] of Object.entries(counts)) document.getElementById(`count-${key}`).textContent = value;
    filter();
  }
  const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  function filter() {
    if (!activeSession || !document.getElementById('search')) return;
    const search = normalize(document.getElementById('search').value), group = document.getElementById('group-filter').value, status = document.getElementById('status-filter').value;
    const d = store.get(activeSession).doc;
    let total = 0;
    for (const g of groups) {
      let visible = 0;
      for (const item of g.items) {
        const row = app.querySelector(`[data-item="${item.id}"]`), v = d.items[item.id] || {};
        const matchStatus = !status || (status==='action' ? Boolean(v.action?.trim()) : (v.status||'pendente')===status);
        row.hidden = !!((group && group!==g.id) || !matchStatus || !normalize([item.id,item.rule,item.title,item.detail,v.note,v.action,v.owner].join(' ')).includes(search));
        if (!row.hidden) visible++;
      }
      app.querySelector(`[data-group="${g.id}"]`).hidden = !visible;
      total += visible;
    }
    document.getElementById('result-count').textContent = `${total} de ${items.length} itens`;
    document.getElementById('no-results').hidden = total>0;
  }
  function download(name,data) {
    const blob = new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'});
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function route() {
    const [id,session] = location.hash.slice(1).split('/');
    current = id; activeSession = null;
    document.title = `${procedures[id]?.title || (id==='shakedown'?'Shakedown':'Checklists')} | AM-07`;
    if (procedures[id]) procedure(id);
    else if (id==='shakedown') {
      if (session) { activeSession = session; shakedown(session); }
      else shakedownIndex();
      if (!started) { started = true; store.connect(); }
    } else home();
  }
  app.addEventListener('submit',async event=>{
    if (event.target.id!=='new-session') return;
    event.preventDefault();
    const form = new FormData(event.target), name = form.get('name').trim(), responsible = form.get('responsible').trim();
    if (!name || !responsible) { announce('Preencha nome e responsável.'); return; }
    const id = store.create(name,responsible);
    location.hash = `shakedown/${id}`;
    if (store.ready) await store.share(id);
  });
  app.addEventListener('input',event=>{
    const target = event.target;
    if (target.id==='run-notes') getRun(current).notes = target.value;
    if (target.id==='search') filter();
    if (target.matches('[data-meta]')) store.update(activeSession,{field:target.dataset.meta,value:target.value});
    if (target.matches('[data-field]') && target.tagName!=='SELECT') store.update(activeSession,{item:target.closest('[data-item]').dataset.item,field:target.dataset.field,value:target.value});
  });
  app.addEventListener('change',event=>{
    const target = event.target;
    if (target.matches('[data-check]')) {
      const run = getRun(current), i = Number(target.dataset.check);
      run.checks[run.stage][i] = target.checked;
      if (!target.checked) run.checks.slice(run.stage+1).forEach(stage=>stage.fill(false));
      procedure(current); document.getElementById(`check-${i}`).focus();
    }
    if (target.matches('select[data-field]')) {
      const row = target.closest('[data-item]');
      if (target.value==='recheck' || target.value==='na') row.querySelector('details').open = true;
      store.update(activeSession,{item:row.dataset.item,field:target.dataset.field,value:target.value});
    }
    if (target.id==='status-filter' || target.id==='group-filter') filter();
  });
  app.addEventListener('click',async event=>{
    const target = event.target.closest('button'); if (!target) return;
    if (target.hasAttribute('data-stage')) { getRun(current).stage = Number(target.dataset.stage); procedure(current,true); }
    if (target.hasAttribute('data-next')) { const r = getRun(current); if (stageDone(r,r.stage)) { r.stage++; procedure(current,true); } }
    if (target.hasAttribute('data-previous')) { getRun(current).stage--; procedure(current,true); }
    if (target.hasAttribute('data-reset') && confirm('Iniciar nova conferência? As marcações e observações desta sessão serão limpas.')) { delete runs[current]; procedure(current,true); }
    if (target.hasAttribute('data-export-run')) download(`am07-${current}-${Date.now()}.json`,{type:current,...getRun(current),procedure:procedures[current]});
    if (target.hasAttribute('data-connect')) { target.disabled = true; try { await store.connect(); } finally { target.disabled = false; } }
    if (target.hasAttribute('data-share')) await store.share(activeSession);
    if (target.hasAttribute('data-print')) {
      // Inclui todos os itens e observações, mesmo quando a tela está filtrada.
      app.querySelectorAll('[data-group],[data-item]').forEach(el=>el.hidden=false);
      app.querySelectorAll('details').forEach(el=>el.open=true);
      window.print(); filter();
    }
    if (target.hasAttribute('data-export')) { const e = store.get(activeSession); download(`am07-shakedown-${activeSession}.json`,{format:'am07-shakedown',version:1,reference:'FSAE-B 2026 EV Rev1',exportedAt:new Date().toISOString(),sync:{cloud:e.cloud,pending:e.dirty,conflict:!!e.conflict},session:e.doc,inspection:groups}); }
    if (target.hasAttribute('data-compare')) { const e = store.get(activeSession); download(`am07-conflito-${activeSession}.json`,{local:e.doc,shared:e.conflict.remote,fields:e.conflict.fields}); }
    if (target.hasAttribute('data-resolve-copy')) { const id = store.resolve(activeSession,true); location.hash = `shakedown/${id}`; }
    if (target.hasAttribute('data-resolve-remote') && confirm('Usar a versão compartilhada? Exporte antes se quiser guardar suas alterações locais.')) { store.resolve(activeSession,false); shakedown(activeSession); }
  });
  store.addEventListener('change',()=>{
    if (activeSession) { if (!document.getElementById('session-sync') && store.get(activeSession)) shakedown(activeSession); else updateSession(); }
    else if (current==='shakedown') updateIndex();
  });
  window.addEventListener('hashchange',route);
  window.addEventListener('online',()=>{ if (started) store.connect(); });
  window.addEventListener('focus',()=>{ if (started) store.ready && activeSession ? store.refresh(activeSession) : store.connect(); });
  window.addEventListener('beforeunload',event=>{
    if (store.list().some(e=>e.dirty||e.sharing||e.conflict) || store.storageError) { event.preventDefault(); event.returnValue = ''; }
  });
  setInterval(()=>{ if (document.hidden || !started) return; if (!store.ready) store.connect(); else if (activeSession) store.refresh(activeSession); else store.connect(); },10000);
  route();
})();
