# Checklists do AM-07

Abra `ferramentas/checklists.html` por um servidor HTTP estático. O endereço antigo
`checklist-energizacao.html` continua abrindo a mesma seleção.

## Conteúdo

- EPIs e preparação: pessoas/área, proteção ocular/facial, luvas e ferramentas.
- Ligar acumulador: área, EPIs/isolamento, barramentos/conexões, BMS/proteções,
  preparação da habilitação e verificação dos estados de HV.
- Ligar inversor/motor: preparação, configuração, cabos HV, acumulador e ensaio.
- [Ensaio de regeneração](checklists.html#regeneracao) com torque no EMRAX e
  regeneração pelo WEG no barramento CC compartilhado com o acumulador.
  A guia inclui a foto da bancada, as verificações, a parada e o registro do ensaio.
- Shakedown: os 119 itens da seção EV da folha FSAE-B 2026 Rev1, páginas 11–19.
  EV66 não está no documento original. As outras seções da inspeção SAE não estão incluídas.

Os textos operacionais são rascunhos para revisão técnica. `checklists-data.js`
concentra os critérios, a sequência e as referências. O relatório da professora
descreve o sistema anterior (~89 Vcc); não foram importados limites de tensão,
classes de luvas, parâmetros do inversor ou sequências específicas de chaves
como se já estivessem aprovados para o AM-07. Acrescentar identificação/fotos dos
comandos e validar a sequência com os responsáveis antes do uso operacional.

Na regeneração, o sensor do BMS mede a corrente líquida do acumulador. O ramo WEG
pode entregar energia ao barramento enquanto o EMRAX consome energia pelo
inversor novo. A revisão técnica precisa confirmar como o WEG respeita o limite
de carga e como os dois inversores e o barramento reagem se o BMS abrir o
contator com o eixo ainda girando. As perguntas de validação e as referências
estão na guia. Registre e exporte as observações também em caso de interrupção.

## Persistência

Os procedimentos mantêm as marcações apenas na sessão da página e permitem
exportar uma conferência em JSON. Recarregar começa uma conferência nova.

Cada shakedown tem ID, responsável, início, última alteração, notas gerais e
status/observações/ação/responsável por item. O salvamento local é automático.
Os horários são exibidos em America/Sao_Paulo. Exportação inclui todos os itens,
mesmo quando a lista está filtrada; impressão também inclui todos os itens.

## Ativar Supabase

1. Revisar e executar `checklists-supabase.sql` no projeto indicado em
   `inventario/cloud-config.js`. O script não altera tabelas ou provedores do inventário.
2. Esse SQL usa o mesmo modelo de compartilhamento por link do inventário:
   as quatro RPCs de shakedown ficam acessíveis a `anon` e `authenticated`.
   Quem acessar a aplicação pode consultar e editar esses registros. Não há
   alegação de identidade: o nome do responsável é um campo preenchido pela equipe.
   Para exigir login, adaptar o controle de membros nas RPCs e no cliente antes
   de ativar. As tabelas ficam em schema privado, com acesso direto revogado.
3. As credenciais públicas existentes são reutilizadas. Opcionalmente definir
   `window.AM07_CHECKLIST_CLOUD = { url, publishableKey }` antes de carregar o store.
   Nunca inserir service-role key no navegador.
4. Abrir Shakedown: deve aparecer “Supabase conectado”. Um registro iniciado
   com conexão é compartilhado automaticamente. Registros locais anteriores
   permanecem locais até clicar “Compartilhar no Supabase”.

Sem migração/conexão, a interface informa que os dados estão apenas no navegador.
Ela não apresenta salvamento local como sincronização concluída. Alterações de
registros já compartilhados ficam em fila local ao perder conexão e são reenviadas
ao reconectar. O servidor fornece os horários e incrementa a revisão.

Atualizações de outros dispositivos são consultadas a cada 10 segundos e ao
voltar à janela. Edições em campos diferentes são mescladas por comparação em
três vias. Se o mesmo campo mudou de formas diferentes, a gravação para e a
interface oferece exportar as duas versões, preservar a local em outro registro
ou usar a compartilhada. Não há sobrescrita silenciosa de conflitos.

Referência técnica: https://supabase.com/docs/guides/database/functions
