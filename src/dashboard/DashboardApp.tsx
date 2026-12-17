import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Download, Lock, LogOut, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { useMassa } from '../core/store';
import { useIdle } from '../hooks/useIdle';
import { downloadText, timestampForFile } from '../services/files';
import { Btn, Card, Field, Notice } from '../admin/ui';
import { Credits } from '../admin/AboutPanel';
import { applyUpdate, onUpdateAvailable } from '../services/pwa';
import {
  countToday, dashToCsv, DashError, deletePeriod, fetchDashboard, filterRows, totalsByDay, totalsByQuestion,
  type DashData, type DashFilter, type DashRow, type QuestionTotal,
} from '../core/dashboard';

const PAGE = 50;
const REFRESH_MS = 60_000;
const IDLE_MS = 30 * 60 * 1000;

const pct = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : '0%');
const errorText = (err: unknown) => (err instanceof DashError ? err.message : 'Não foi possível carregar os resultados.');

function Gate({ url, onEnter }: { url: string; onEnter: (password: string, data: DashData) => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Versão nova do site pendente: entra aqui, antes da senha.
  useEffect(() => onUpdateAvailable((available) => available && applyUpdate()), []);

  async function submit() {
    if (!password || busy) return;
    setBusy(true);
    setError('');
    try {
      onEnter(password, await fetchDashboard(url, password));
    } catch (err) {
      setPassword('');
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-root flex min-h-full flex-col items-center justify-center gap-6 bg-bg p-6 text-ink">
      <form
        className="glass w-full max-w-sm rounded-3xl p-6 text-center"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Lock className="mx-auto h-10 w-10 text-primary" aria-hidden="true" />
        <h1 className="mt-2 font-display text-2xl font-bold">Resultados da pesquisa</h1>
        <p className="mt-1 text-sm text-ink/70">Digite a senha do painel administrativo.</p>
        <input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          aria-label="Senha"
          value={password}
          disabled={busy}
          onChange={(e) => setPassword(e.target.value.replace(/\D/g, '').slice(0, 12))}
          className="mt-4 w-full text-center text-2xl tracking-[0.5em]"
        />
        <p className="mt-2 min-h-[1.5rem] text-sm text-danger" role="alert">
          {error}
        </p>
        <button type="submit" disabled={busy || !password} className="mt-2 min-h-[56px] w-full rounded-xl bg-primary text-lg font-bold text-bg disabled:opacity-40">
          {busy ? 'Conferindo…' : 'Entrar'}
        </button>
        <a href="#/" className="mt-4 inline-flex min-h-[44px] items-center text-sm font-semibold text-ink/70 underline">
          Voltar à pesquisa
        </a>
      </form>
      <Credits compact />
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="glass rounded-2xl p-4">
      <p className="text-sm font-semibold text-ink/70">{label}</p>
      <p className="font-display text-3xl font-bold tabular-nums" data-testid={`tile-${label}`}>
        {value}
      </p>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
    </div>
  );
}

/** Barras horizontais de uma pergunta; tocar numa barra filtra os participantes por aquela resposta. */
function QuestionCard({ total, selected, onPick }: { total: QuestionTotal; selected?: string; onPick: (answer: string) => void }) {
  const max = Math.max(1, ...total.options.map((o) => o.count));
  return (
    <Card title={total.question}>
      <p className="-mt-2 mb-3 text-xs text-ink/60">
        {total.answered} {total.answered === 1 ? 'pessoa respondeu' : 'pessoas responderam'}
        {!total.freeText && ' · toque numa resposta para ver quem escolheu'}
      </p>
      {total.freeText ? (
        <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
          {total.options.slice(0, 60).map((o) => (
            <li key={o.label} className="rounded-lg bg-bg px-3 py-2">
              {o.label}
              {o.count > 1 && <span className="ml-2 text-ink/60">× {o.count}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <ul className="flex flex-col gap-1">
          {total.options.map((o) => {
            const on = selected === o.label;
            return (
              <li key={o.label}>
                <button
                  type="button"
                  aria-pressed={on}
                  title={`${o.label}: ${o.count} (${pct(o.count, total.answered)})`}
                  onClick={() => onPick(o.label)}
                  className={`w-full rounded-lg px-2 py-1.5 text-left hover:bg-primary/10 ${on ? 'bg-primary/15 ring-2 ring-primary' : ''}`}
                >
                  <span className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-semibold">{o.label}</span>
                    <span className="whitespace-nowrap tabular-nums text-ink/80">
                      {o.count} · {pct(o.count, total.answered)}
                    </span>
                  </span>
                  <span className="mt-1 block h-3 rounded bg-ink/10" aria-hidden="true">
                    <span className="block h-3 rounded bg-primary" style={{ width: `${Math.max(1.5, (o.count / max) * 100)}%` }} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function DaysChart({ days }: { days: { day: string; label: string; count: number }[] }) {
  const shown = days.slice(-31);
  const max = Math.max(1, ...shown.map((d) => d.count));
  return (
    <Card title="Participações por dia">
      <div className="flex h-40 items-end gap-[2px] overflow-x-auto" role="img" aria-label={shown.map((d) => `${d.label}: ${d.count}`).join(', ')}>
        {shown.map((d) => (
          <div key={d.day} className="flex h-full min-w-[2.25rem] flex-1 flex-col items-center justify-end gap-1" title={`${d.label}: ${d.count}`}>
            <span className="text-xs font-semibold tabular-nums">{d.count}</span>
            <span className="w-full max-w-[3rem] rounded-t bg-primary" style={{ height: `${Math.max(3, (d.count / max) * 70)}%` }} />
            <span className="text-xs text-ink/70">{d.label}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

const brDate = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * Exclusão de um período inteiro, direto na planilha. Só acontece depois de a pessoa
 * digitar a senha de novo; quem confere é a planilha, não esta tela.
 */
function DeletePeriodCard({ url, rows, onDeleted }: { url: string; rows: readonly DashRow[]; onDeleted: () => Promise<void> }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const valid = Boolean(from && to && from <= to);
  const count = valid ? filterRows(rows, { from, to }).length : 0;
  const period = valid ? (from === to ? `do dia ${brDate(from)}` : `de ${brDate(from)} a ${brDate(to)}`) : '';
  const change = (set: (v: string) => void) => (v: string) => {
    set(v);
    setAsking(false);
    setPassword('');
    setMsg(null);
  };

  async function confirm() {
    if (!password || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const removed = await deletePeriod(url, password, from, to);
      setAsking(false);
      setFrom('');
      setTo('');
      setMsg({ tone: 'ok', text: removed === 1 ? '1 participação excluída da planilha.' : `${removed} participações excluídas da planilha.` });
      await onDeleted();
    } catch (err) {
      setMsg({ tone: 'error', text: errorText(err) });
    } finally {
      setPassword('');
      setBusy(false);
    }
  }

  return (
    <Card title="Excluir participações de um período">
      <p className="-mt-2 mb-3 text-sm text-ink/80">
        Apaga da planilha todas as participações feitas entre as duas datas, de todos os eventos. Use para limpar testes ou encerrar um período.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Excluir de">
          <input type="date" value={from} max={to || undefined} onChange={(e) => change(setFrom)(e.target.value)} />
        </Field>
        <Field label="Excluir até">
          <input type="date" value={to} min={from || undefined} onChange={(e) => change(setTo)(e.target.value)} />
        </Field>
        {!asking && (
          <Btn tone="danger" disabled={!valid || count === 0} onClick={() => { setMsg(null); setAsking(true); }}>
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Excluir período
          </Btn>
        )}
      </div>
      {from && to && from > to && <p className="mt-2 text-sm text-danger">A data inicial precisa ser anterior à final.</p>}
      {valid && (
        <p className="mt-3 text-sm font-semibold" data-testid="delete-count">
          {count === 0 ? `Nenhuma participação ${period}.` : `${count} ${count === 1 ? 'participação' : 'participações'} ${period}.`}
        </p>
      )}
      {asking && valid && (
        <form
          className="mt-4 grid max-w-md gap-3 rounded-xl border border-danger/50 bg-danger/10 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          <p className="text-sm">
            <strong>
              Excluir {count} {count === 1 ? 'participação' : 'participações'} {period}?
            </strong>{' '}
            As linhas saem da planilha e não voltam pelo dashboard. Para confirmar, digite a senha de novo.
          </p>
          <Field label="Senha do dashboard">
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              value={password}
              disabled={busy}
              onChange={(e) => setPassword(e.target.value.replace(/\D/g, '').slice(0, 12))}
            />
          </Field>
          <div className="flex flex-wrap gap-3">
            <Btn tone="danger" type="submit" disabled={busy || !password}>
              {busy ? 'Excluindo…' : 'Confirmar exclusão'}
            </Btn>
            <Btn disabled={busy} onClick={() => { setAsking(false); setPassword(''); }}>
              Cancelar
            </Btn>
          </div>
        </form>
      )}
      {msg && (
        <div className="mt-3">
          <Notice tone={msg.tone}>{msg.text}</Notice>
        </div>
      )}
      <p className="mt-3 text-xs text-ink/60">
        A exclusão vale para a planilha e para este dashboard. Cada totem continua com a própria cópia no aparelho (painel → Participantes e
        resultados).
      </p>
    </Card>
  );
}

export default function DashboardApp() {
  const { config } = useMassa();
  const url = config.sync.url;
  const [password, setPassword] = useState<string | null>(null);
  const [data, setData] = useState<DashData | null>(null);
  const [filter, setFilter] = useState<DashFilter>({});
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const loading = useRef(false);

  useEffect(() => {
    document.title = 'Resultados — Pesquisa Massa FM';
  }, []);

  const leave = useCallback(() => {
    setPassword(null);
    setData(null);
    setFilter({});
  }, []);

  const reload = useCallback(async () => {
    if (!password || loading.current) return;
    loading.current = true;
    setBusy(true);
    try {
      setData(await fetchDashboard(url, password));
      setError('');
    } catch (err) {
      // Senha trocada ou acesso bloqueado: volta para a tela de entrada.
      if (err instanceof DashError && ['senha', 'bloqueado', 'sem_senha'].includes(err.code)) leave();
      else setError(errorText(err));
    } finally {
      loading.current = false;
      setBusy(false);
    }
  }, [password, url, leave]);

  // Atualiza sozinho enquanto a aba está aberta e visível.
  useEffect(() => {
    if (!password) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void reload();
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [password, reload]);

  useIdle(IDLE_MS, leave, password !== null);

  const set = (patch: Partial<DashFilter>) => {
    setShown(PAGE);
    setFilter((f) => ({ ...f, ...patch }));
  };

  const rows = data?.rows ?? [];
  const questions = data?.questions ?? [];
  const events = useMemo(() => [...new Set(rows.map((r) => r.event).filter(Boolean))].sort(), [rows]);
  const surveys = useMemo(() => [...new Set(rows.map((r) => r.survey).filter(Boolean))].sort(), [rows]);
  // Os gráficos mostram o recorte por evento, pesquisa, período e busca; a resposta escolhida filtra só a lista.
  const base = useMemo(() => filterRows(rows, { ...filter, question: undefined, answer: undefined }), [rows, filter]);
  const list = useMemo(() => filterRows(rows, filter), [rows, filter]);
  const totals = useMemo(() => totalsByQuestion(base, questions), [base, questions]);
  const days = useMemo(() => totalsByDay(base), [base]);
  const listQuestions = useMemo(() => questions.filter((q) => list.some((r) => r.answers[q])), [questions, list]);

  if (!password || !data) {
    return (
      <Gate
        url={url}
        onEnter={(pw, d) => {
          setPassword(pw);
          setData(d);
        }}
      />
    );
  }

  const optIn = base.filter((r) => r.optIn).length;
  const hasFilter = Object.values(filter).some(Boolean);

  return (
    <div className="admin-root bg-bg text-ink">
      <header className="sticky top-0 z-20 border-b border-primary/20 bg-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 sm:py-3">
          <BarChart3 className="hidden h-7 w-7 text-primary sm:block" aria-hidden="true" />
          <div className="mr-auto min-w-0">
            <h1 className="font-display text-base font-bold sm:text-xl">Resultados — Pesquisa Massa FM</h1>
            <p className="text-xs text-ink/60" data-testid="dash-updated">
              Atualizado às {new Date(data.loadedAt).toLocaleTimeString('pt-BR')} · atualiza sozinho a cada minuto
            </p>
          </div>
          <Btn onClick={() => void reload()} disabled={busy}>
            <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" /> Atualizar
          </Btn>
          <Btn tone="primary" onClick={leave}>
            <LogOut className="h-4 w-4" aria-hidden="true" /> Sair
          </Btn>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6">
        {error && <Notice tone="error">{error} Mostrando os dados da última atualização.</Notice>}

        <Card>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-[2fr_1fr_1fr_auto_auto] [&>label]:min-w-0 [&>label:first-child]:col-span-2 lg:[&>label:first-child]:col-span-1 [&_input]:w-full [&_select]:w-full">
            <Field label="Buscar">
              <span className="relative block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/50" aria-hidden="true" />
                <input
                  type="search"
                  className="w-full !pl-9"
                  placeholder="Telefone, resposta, evento…"
                  value={filter.search ?? ''}
                  onChange={(e) => set({ search: e.target.value })}
                />
              </span>
            </Field>
            <Field label="Evento">
              <select value={filter.event ?? ''} onChange={(e) => set({ event: e.target.value || undefined })}>
                <option value="">Todos</option>
                {events.map((e) => (
                  <option key={e}>{e}</option>
                ))}
              </select>
            </Field>
            <Field label="Pesquisa">
              <select value={filter.survey ?? ''} onChange={(e) => set({ survey: e.target.value || undefined })}>
                <option value="">Todas</option>
                {surveys.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </Field>
            <Field label="De">
              <input type="date" value={filter.from ?? ''} onChange={(e) => set({ from: e.target.value || undefined })} />
            </Field>
            <Field label="Até">
              <input type="date" value={filter.to ?? ''} onChange={(e) => set({ to: e.target.value || undefined })} />
            </Field>
          </div>
          {hasFilter && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              {filter.question && filter.answer && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 py-1 pl-3 pr-1 font-semibold">
                  {filter.question}: {filter.answer}
                  <button
                    type="button"
                    aria-label="Tirar o filtro de resposta"
                    onClick={() => set({ question: undefined, answer: undefined })}
                    className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-primary/20"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </span>
              )}
              <button type="button" onClick={() => { setShown(PAGE); setFilter({}); }} className="min-h-[44px] px-2 font-semibold text-primary underline">
                Limpar filtros
              </button>
            </div>
          )}
        </Card>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label="Participações" value={base.length} hint={hasFilter ? `de ${rows.length} no total` : undefined} />
          <Tile label="Hoje" value={countToday(base)} />
          <Tile label="Aceitam comunicações" value={optIn} hint={`${pct(optIn, base.length)} das participações`} />
          <Tile label="Eventos" value={new Set(base.map((r) => r.event)).size} />
        </div>

        {rows.length === 0 ? (
          <Notice tone="info">A planilha ainda não recebeu nenhuma participação.</Notice>
        ) : base.length === 0 ? (
          <Notice tone="warn">Nenhuma participação com esses filtros.</Notice>
        ) : (
          <>
            {days.length > 1 && <DaysChart days={days} />}
            <div className="grid gap-4 lg:grid-cols-2">
              {totals.map((t) => (
                <QuestionCard
                  key={t.question}
                  total={t}
                  selected={filter.question === t.question ? filter.answer : undefined}
                  onPick={(answer) =>
                    filter.question === t.question && filter.answer === answer ? set({ question: undefined, answer: undefined }) : set({ question: t.question, answer })
                  }
                />
              ))}
            </div>
          </>
        )}

        {base.length > 0 && (
          <Card
            title={`Participantes (${list.length})`}
            actions={
              <Btn onClick={() => downloadText(`pesquisa-massa-resultados-${timestampForFile()}.csv`, dashToCsv(list, questions), 'text/csv')} disabled={list.length === 0}>
                <Download className="h-4 w-4" aria-hidden="true" /> Baixar planilha (CSV)
              </Btn>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-ink/15 text-ink/70">
                    <th className="px-2 py-2">Data e hora</th>
                    <th className="px-2 py-2">Telefone</th>
                    <th className="px-2 py-2">Evento</th>
                    <th className="px-2 py-2">Comunicações</th>
                    {listQuestions.map((q) => (
                      <th key={q} className="px-2 py-2">
                        {q}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {list.slice(0, shown).map((r) => (
                    <tr key={r.id} className="border-b border-ink/10 align-top">
                      <td className="whitespace-nowrap px-2 py-2 tabular-nums">{r.when}</td>
                      <td className="whitespace-nowrap px-2 py-2 font-semibold tabular-nums">{r.phone}</td>
                      <td className="px-2 py-2">{r.event}</td>
                      <td className="px-2 py-2">{r.optIn ? 'Sim' : 'Não'}</td>
                      {listQuestions.map((q) => (
                        <td key={q} className="px-2 py-2">
                          {(r.answers[q] ?? []).join(', ')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {list.length > shown && (
              <Btn className="mt-4" onClick={() => setShown((n) => n + PAGE)}>
                Mostrar mais ({list.length - shown} restantes)
              </Btn>
            )}
          </Card>
        )}

        <DeletePeriodCard url={url} rows={rows} onDeleted={reload} />

        <p className="text-xs text-ink/60">
          Dados pessoais coletados com consentimento. Use os telefones só para a finalidade informada ao participante e trate os arquivos baixados como
          confidenciais.
        </p>
      </main>
    </div>
  );
}
