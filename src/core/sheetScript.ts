/**
 * Script do Google Apps Script que recebe as participações e grava na planilha.
 * Fica aqui para o painel mostrar o texto pronto para copiar: cole em
 * Extensões → Apps Script da planilha e publique como "App da Web".
 *
 * - Só aceita envios com a senha combinada (TOKEN).
 * - Cada participação tem um id: reenvios não duplicam linhas.
 * - As perguntas viram colunas; perguntas novas ganham colunas novas no fim.
 * - O dashboard lê a planilha por aqui, com a senha do painel: ela é conferida
 *   pelo script (no Google), nunca pelo navegador, e fica guardada só como hash.
 */
export const SCRIPT_VERSION = 3;

export function sheetScript(token: string): string {
  return `// Pesquisa Massa FM — recebe as participações do totem e grava nesta planilha.
var TOKEN = ${JSON.stringify(token || 'TROQUE-ESTA-SENHA')};
var VERSAO = ${SCRIPT_VERSION};
var ABA = 'Participantes';
var FIXAS = ['id', 'data_hora', 'evento', 'pesquisa', 'telefone', 'aceita_comunicacoes', 'versao_consentimento', 'totem', 'recebido_em'];

var SENHA_PADRAO = '1234'; // PIN de fábrica do app: público, nunca serve para o dashboard
var MAX_FALHAS = 5;         // senhas erradas seguidas antes de bloquear
var BLOQUEIO_SEG = 900;     // 15 minutos

function doPost(e) {
  var dados;
  try {
    dados = JSON.parse(e.postData.contents);
  } catch (erro) {
    return resposta({ ok: false, erro: 'formato' });
  }
  try {
    if (dados.acao === 'painel') return painel(dados);
    if (dados.acao === 'excluirPeriodo') return excluirPeriodo(dados);
    if (dados.acao === 'definirSenha') return definirSenha(dados);
    if (dados.acao === 'estado') return estado(dados);
  } catch (erro) {
    return resposta({ ok: false, erro: String(erro) });
  }
  return gravar(dados);
}

// ---- Dashboard: leitura protegida pela senha do painel ----

function hashSenha(sal, senha) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sal + senha, Utilities.Charset.UTF_8)
    .map(function (b) { return ((b + 256) % 256).toString(16); }).join('-');
}

function temSenha() {
  return !!PropertiesService.getScriptProperties().getProperty('PAINEL_HASH');
}

function senhaConfere(senha) {
  var p = PropertiesService.getScriptProperties();
  var hash = p.getProperty('PAINEL_HASH');
  return !!hash && hashSenha(p.getProperty('PAINEL_SAL'), String(senha || '')) === hash;
}

function bloqueado() {
  return Number(CacheService.getScriptCache().get('falhas') || 0) >= MAX_FALHAS;
}

function falhou() {
  var c = CacheService.getScriptCache();
  c.put('falhas', String(Number(c.get('falhas') || 0) + 1), BLOQUEIO_SEG);
}

function painel(dados) {
  if (!temSenha()) return resposta({ ok: false, erro: 'sem_senha' });
  if (bloqueado()) return resposta({ ok: false, erro: 'bloqueado' });
  if (!senhaConfere(dados.senha)) {
    falhou();
    return resposta({ ok: false, erro: 'senha_painel' });
  }
  CacheService.getScriptCache().remove('falhas');
  var aba = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABA);
  var valores = aba && aba.getLastRow() > 0 ? aba.getDataRange().getDisplayValues() : [FIXAS];
  return resposta({ ok: true, cabecalho: valores[0], linhas: valores.slice(1) });
}

// Apaga da planilha as participações feitas entre dois dias (inclusive). Exige a senha do painel.
// As datas chegam como AAAA-MM-DD e são comparadas com o dia escrito na coluna data_hora.
function excluirPeriodo(dados) {
  if (!temSenha()) return resposta({ ok: false, erro: 'sem_senha' });
  if (bloqueado()) return resposta({ ok: false, erro: 'bloqueado' });
  if (!senhaConfere(dados.senha)) {
    falhou();
    return resposta({ ok: false, erro: 'senha_painel' });
  }
  CacheService.getScriptCache().remove('falhas');
  var de = String(dados.de || '');
  var ate = String(dados.ate || '');
  var formato = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
  if (!formato.test(de) || !formato.test(ate) || de > ate) return resposta({ ok: false, erro: 'periodo' });

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var aba = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABA);
    if (!aba || aba.getLastRow() < 2) return resposta({ ok: true, excluidos: 0 });
    var coluna = aba.getRange(1, 1, 1, aba.getLastColumn()).getDisplayValues()[0].indexOf('data_hora') + 1;
    if (!coluna) return resposta({ ok: false, erro: 'sem_coluna_data' });
    var datas = aba.getRange(2, coluna, aba.getLastRow() - 1, 1).getDisplayValues();
    var excluidos = 0;
    var fim = -1; // última linha (índice em "datas") do bloco seguido que será apagado
    for (var i = datas.length - 1; i >= -1; i--) {
      var dentro = false;
      if (i >= 0) {
        var m = /^([0-9]{1,2})[/]([0-9]{1,2})[/]([0-9]{4})/.exec(String(datas[i][0]).trim());
        if (m) {
          var dia = m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
          dentro = dia >= de && dia <= ate;
        }
      }
      if (dentro) {
        if (fim === -1) fim = i;
      } else if (fim !== -1) {
        aba.deleteRows(i + 3, fim - i); // de baixo para cima: as linhas de cima não mudam de lugar
        excluidos += fim - i;
        fim = -1;
      }
    }
    return resposta({ ok: true, excluidos: excluidos });
  } finally {
    lock.releaseLock();
  }
}

// Define ou troca a senha do dashboard. A primeira vez exige a senha de envio (TOKEN);
// depois, só troca quem souber a senha atual.
function definirSenha(dados) {
  var nova = String(dados.nova || '');
  if (!/^[0-9]{4,12}$/.test(nova)) return resposta({ ok: false, erro: 'formato' });
  if (nova === SENHA_PADRAO) return resposta({ ok: false, erro: 'senha_padrao' });
  if (bloqueado()) return resposta({ ok: false, erro: 'bloqueado' });
  var existe = temSenha();
  if (existe && senhaConfere(nova)) return resposta({ ok: true });
  if (existe ? !senhaConfere(dados.atual) : dados.token !== TOKEN) {
    falhou();
    return resposta({ ok: false, erro: existe ? 'senha_painel' : 'senha' });
  }
  var sal = Utilities.getUuid();
  var p = PropertiesService.getScriptProperties();
  p.setProperty('PAINEL_SAL', sal);
  p.setProperty('PAINEL_HASH', hashSenha(sal, nova));
  return resposta({ ok: true });
}

function estado(dados) {
  if (dados.token !== TOKEN) return resposta({ ok: false, erro: 'senha' });
  return resposta({ ok: true, temSenha: temSenha(), versao: VERSAO });
}

// Esqueceu a senha do dashboard? Escolha esta função no editor e clique em Executar.
// Depois, no painel do app, defina a senha de novo.
function apagarSenhaDoPainel() {
  var p = PropertiesService.getScriptProperties();
  p.deleteProperty('PAINEL_HASH');
  p.deleteProperty('PAINEL_SAL');
  CacheService.getScriptCache().remove('falhas');
}

// ---- Totem: grava as participações ----

function gravar(dados) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (dados.token !== TOKEN) return resposta({ ok: false, erro: 'senha' });

    var planilha = SpreadsheetApp.getActiveSpreadsheet();
    var aba = planilha.getSheetByName(ABA) || planilha.insertSheet(ABA);
    if (aba.getLastRow() === 0) {
      aba.appendRow(FIXAS);
      aba.setFrozenRows(1);
      aba.getRange(1, 1, 1, FIXAS.length).setFontWeight('bold');
    }
    var cabecalho = aba.getRange(1, 1, 1, aba.getLastColumn()).getValues()[0].map(String);
    var existentes = {};
    if (aba.getLastRow() > 1) {
      aba.getRange(2, 1, aba.getLastRow() - 1, 1).getValues().forEach(function (l) { existentes[l[0]] = true; });
    }

    var salvos = [];
    (dados.rows || []).forEach(function (r) {
      if (!r || !r.id) return;
      salvos.push(r.id);
      if (existentes[r.id]) return; // reenvio: já está na planilha
      existentes[r.id] = true;
      (r.respostas || []).forEach(function (a) {
        if (cabecalho.indexOf(a.pergunta) === -1) {
          cabecalho.push(a.pergunta);
          aba.getRange(1, cabecalho.length).setValue(a.pergunta).setFontWeight('bold');
        }
      });
      var linha = cabecalho.map(function () { return ''; });
      var fixos = {
        id: r.id, data_hora: r.data_hora, evento: r.evento, pesquisa: r.pesquisa, telefone: r.telefone,
        aceita_comunicacoes: r.aceita_comunicacoes, versao_consentimento: r.versao_consentimento,
        totem: dados.totem || '', recebido_em: Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm:ss')
      };
      Object.keys(fixos).forEach(function (k) { var i = cabecalho.indexOf(k); if (i !== -1) linha[i] = fixos[k]; });
      (r.respostas || []).forEach(function (a) { linha[cabecalho.indexOf(a.pergunta)] = a.resposta; });
      var destino = aba.getRange(aba.getLastRow() + 1, 1, 1, linha.length);
      destino.setNumberFormat('@'); // texto puro: o telefone não vira número nem fórmula
      destino.setValues([linha]);
    });
    return resposta({ ok: true, salvos: salvos });
  } catch (erro) {
    return resposta({ ok: false, erro: String(erro) });
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return resposta({ ok: true, app: 'Pesquisa Massa FM', versao: VERSAO });
}

function resposta(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
`;
}
