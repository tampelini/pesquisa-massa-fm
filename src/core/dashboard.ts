import { Capacitor } from '@capacitor/core';
import { toCsv } from '../services/csv';
import type { MassaSyncConfig } from './types';

/*
 * Dashboard de resultados: lê a planilha do Google Sheets pelo mesmo script que
 * recebe as participações. A senha é a do painel administrativo, mas quem a
 * confere é o script (no Google): sem a senha certa, nenhum dado sai da planilha.
 * A senha fica só na memória da aba aberta e nenhum dado vai para o console.
 */

const FIXED = ['id', 'data_hora', 'evento', 'pesquisa', 'telefone', 'aceita_comunicacoes', 'versao_consentimento', 'totem', 'recebido_em'];

export interface DashRow {
  id: string;
  /** Data e hora como estão na planilha. */
  when: string;
  /** A mesma data em milissegundos (0 quando não dá para ler). */
  time: number;
  event: string;
  survey: string;
  phone: string;
  optIn: boolean;
  device: string;
  /** Respostas por pergunta; múltipla escolha vira várias. */
  answers: Record<string, string[]>;
}

export interface DashData {
  questions: string[];
  rows: DashRow[];
  loadedAt: number;
}

export type DashErrorCode = 'periodo' | 'senha' | 'bloqueado' | 'sem_senha' | 'senha_padrao' | 'script_antigo' | 'rede' | 'sem_planilha' | 'outro';

export class DashError extends Error {
  constructor(public code: DashErrorCode, message: string) {
    super(message);
  }
}

const MESSAGES: Record<DashErrorCode, string> = {
  periodo: 'Período inválido: confira as duas datas.',
  senha: 'Senha incorreta.',
  bloqueado: 'Muitas senhas erradas. O acesso fica bloqueado por 15 minutos.',
  sem_senha: 'O dashboard ainda não tem senha. No painel administrativo do totem, abra "Dashboard" e ative o acesso.',
  senha_padrao: 'O PIN padrão não pode ser usado no dashboard. Troque o PIN em Segurança.',
  script_antigo: 'A planilha ainda está com o script antigo. No painel, abra "Envio online", copie o script novo, cole na planilha e publique uma nova versão.',
  rede: 'Sem conexão com a planilha. Confira a internet e tente de novo.',
  sem_planilha: 'Este aparelho não tem uma planilha configurada. No painel, abra "Envio online".',
  outro: 'A planilha não respondeu como esperado.',
};

const fail = (code: DashErrorCode, detail?: string) => new DashError(code, detail ? `${MESSAGES[code]} (${detail})` : MESSAGES[code]);

async function call(url: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!/^https:\/\/\S+\.\S+/.test(url.trim())) throw fail('sem_planilha');
  let res: Response;
  try {
    res = await fetch(url.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
    });
  } catch {
    throw fail('rede');
  }
  if (!res.ok) throw fail('outro', `erro ${res.status}`);
  let data: Record<string, unknown>;
  try {
    data = await res.json();
  } catch {
    throw fail('outro');
  }
  if (data.ok) return data;
  switch (data.erro) {
    case 'senha_painel':
      throw fail('senha');
    case 'bloqueado':
      throw fail('bloqueado');
    case 'sem_senha':
      throw fail('sem_senha');
    case 'senha_padrao':
      throw fail('senha_padrao');
    case 'periodo':
      throw fail('periodo');
    case 'senha':
      // O script antigo só conhece a senha de envio e responde assim a qualquer pedido novo.
      throw body.acao === 'painel' || body.acao === 'excluirPeriodo' ? fail('script_antigo') : fail('outro', 'senha de envio diferente da que está no script');
    default:
      throw fail('outro', typeof data.erro === 'string' ? data.erro : undefined);
  }
}

/** "17/12/2026, 14:30:05" → milissegundos. */
export function parseSheetDate(text: string): number {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(text.trim());
  if (!m) return 0;
  const t = new Date(+m[3], +m[2] - 1, +m[1], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)).getTime();
  return Number.isNaN(t) ? 0 : t;
}

export function parseSheet(header: unknown, lines: unknown): Pick<DashData, 'questions' | 'rows'> {
  const head = Array.isArray(header) ? header.map(String) : [];
  const col = (name: string) => head.indexOf(name);
  const questionCols = head.map((name, i) => ({ name, i })).filter((c) => c.name && !FIXED.includes(c.name));
  const rows: DashRow[] = [];
  for (const raw of Array.isArray(lines) ? lines : []) {
    if (!Array.isArray(raw)) continue;
    const get = (name: string) => String(raw[col(name)] ?? '').trim();
    if (!get('id') && !get('data_hora')) continue;
    const answers: Record<string, string[]> = {};
    for (const q of questionCols) {
      const values = String(raw[q.i] ?? '').split(' | ').map((v) => v.trim()).filter(Boolean);
      if (values.length) answers[q.name] = values;
    }
    const when = get('data_hora');
    rows.push({
      id: get('id') || `linha-${rows.length}`,
      when,
      time: parseSheetDate(when),
      event: get('evento'),
      survey: get('pesquisa'),
      phone: get('telefone'),
      optIn: get('aceita_comunicacoes').toLowerCase() === 'sim',
      device: get('totem'),
      answers,
    });
  }
  rows.sort((a, b) => b.time - a.time);
  return { questions: questionCols.map((q) => q.name), rows };
}

export async function fetchDashboard(url: string, password: string): Promise<DashData> {
  const data = await call(url, { acao: 'painel', senha: password });
  return { ...parseSheet(data.cabecalho, data.linhas), loadedAt: Date.now() };
}

/**
 * Apaga da planilha as participações feitas entre dois dias (AAAA-MM-DD, inclusive).
 * A senha é conferida de novo pela planilha. Devolve quantas linhas foram apagadas.
 */
export async function deletePeriod(url: string, password: string, from: string, to: string): Promise<number> {
  if (!from || !to || from > to) throw fail('periodo');
  const data = await call(url, { acao: 'excluirPeriodo', senha: password, de: from, ate: to });
  if (typeof data.excluidos !== 'number') throw fail('script_antigo');
  return data.excluidos;
}

/** A planilha já tem senha de dashboard? (null = script antigo, sem dashboard) */
export async function dashboardHasPassword(sync: MassaSyncConfig): Promise<boolean | null> {
  try {
    const data = await call(sync.url, { acao: 'estado', token: sync.token.trim() });
    return typeof data.temSenha === 'boolean' ? data.temSenha : null;
  } catch (err) {
    if (err instanceof DashError && err.code === 'rede') throw err;
    // O script antigo trata o pedido como envio vazio e não informa "temSenha".
    return null;
  }
}

/** Define (primeira vez) ou troca (com a senha atual) a senha do dashboard. */
export async function setDashboardPassword(sync: MassaSyncConfig, current: string, next: string): Promise<void> {
  const data = await call(sync.url, { acao: 'definirSenha', token: sync.token.trim(), atual: current, nova: next });
  // O script antigo responde "ok" com a lista de salvos, sem ter gravado senha nenhuma.
  if ('salvos' in data) throw fail('script_antigo');
}

// ---- Filtros e totais ----

export interface DashFilter {
  event?: string;
  survey?: string;
  /** AAAA-MM-DD */
  from?: string;
  to?: string;
  search?: string;
  question?: string;
  answer?: string;
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const dayStart = (iso: string) => new Date(`${iso}T00:00:00`).getTime();

export function filterRows(rows: readonly DashRow[], f: DashFilter): DashRow[] {
  const from = f.from ? dayStart(f.from) : null;
  const to = f.to ? dayStart(f.to) + 86_400_000 : null;
  const term = fold(f.search?.trim() ?? '');
  const digits = term.replace(/\D/g, '');
  const onlyPhone = digits.length > 0 && /^[\d\s()+.-]+$/.test(term);
  return rows.filter((r) => {
    if (f.event && r.event !== f.event) return false;
    if (f.survey && r.survey !== f.survey) return false;
    if (from !== null && r.time < from) return false;
    if (to !== null && r.time >= to) return false;
    if (f.question && f.answer && !(r.answers[f.question] ?? []).includes(f.answer)) return false;
    if (!term) return true;
    if (onlyPhone) return r.phone.replace(/\D/g, '').includes(digits);
    const hay = fold([r.phone, r.event, r.survey, r.device, r.when, ...Object.values(r.answers).flat()].join(' '));
    return hay.includes(term);
  });
}

export interface QuestionTotal {
  question: string;
  /** Quantas pessoas responderam. */
  answered: number;
  /** Texto livre: muitas respostas diferentes, sem repetição que valha um gráfico. */
  freeText: boolean;
  options: { label: string; count: number }[];
}

export function totalsByQuestion(rows: readonly DashRow[], questions: readonly string[]): QuestionTotal[] {
  return questions
    .map((question) => {
      const counts = new Map<string, number>();
      let answered = 0;
      for (const r of rows) {
        const values = r.answers[question];
        if (!values) continue;
        answered++;
        for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
      }
      const options = [...counts.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
      const freeText = options.length > 12 && options.length > answered * 0.6;
      return { question, answered, freeText, options };
    })
    .filter((t) => t.answered > 0);
}

const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Participações por dia, do mais antigo ao mais recente (só dias com participação). */
export function totalsByDay(rows: readonly DashRow[]): { day: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) if (r.time) counts.set(dayKey(r.time), (counts.get(dayKey(r.time)) ?? 0) + 1);
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, count]) => ({ day, label: `${day.slice(8)}/${day.slice(5, 7)}`, count }));
}

export const countToday = (rows: readonly DashRow[], now = Date.now()) => rows.filter((r) => r.time && dayKey(r.time) === dayKey(now)).length;

export function dashToCsv(rows: readonly DashRow[], questions: readonly string[]): string {
  return toCsv([
    ['data_hora', 'evento', 'pesquisa', 'telefone', 'aceita_comunicacoes', 'totem', ...questions],
    ...rows.map((r) => [r.when, r.event, r.survey, r.phone, r.optIn ? 'sim' : 'nao', r.device, ...questions.map((q) => (r.answers[q] ?? []).join(' | '))]),
  ]);
}

/** Endereço publicado do app: o link que o APK mostra para abrir o dashboard em outros aparelhos. */
const PUBLISHED = 'https://tampelini.github.io/pesquisa-massa-fm/';

export const dashboardLink = () => (Capacitor.isNativePlatform() ? PUBLISHED : window.location.origin + window.location.pathname) + '#/dashboard';
