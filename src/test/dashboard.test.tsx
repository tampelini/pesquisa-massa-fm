import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../App';
import { __resetDBForTests } from '../services/db';
import { setPin, sha256Hex, verifyPin } from '../services/pin';
import { DEFAULT_MASSA_CONFIG, DEFAULT_MASSA_EVENTS, DEFAULT_MASSA_SURVEYS } from '../core/defaults';
import { __resetMassaForTests, loadMassa, resolveActive, saveMassaConfig, submitParticipation } from '../core/store';
import { syncPending } from '../core/sync';
import { sheetScript } from '../core/sheetScript';
import {
  countToday, dashboardHasPassword, dashToCsv, DashError, deletePeriod, fetchDashboard, filterRows, parseSheet, parseSheetDate, setDashboardPassword, totalsByDay, totalsByQuestion,
} from '../core/dashboard';
import type { MassaDraftAnswers, MassaSyncConfig } from '../core/types';

const URL_OK = 'https://script.google.com/macros/s/AKfycbxEXEMPLO-123_abc/exec';
const SYNC: MassaSyncConfig = { enabled: true, url: URL_OK, token: 'senha-de-teste-123', device: 'Totem 1' };
const PIN = '482915';

/**
 * Roda o script de verdade (o mesmo texto colado na planilha) sobre uma planilha
 * de mentira, e liga o fetch nele. Assim os testes cobrem totem → planilha → dashboard.
 */
function fakeGoogle(token = SYNC.token) {
  const cells: string[][] = [];
  const props = new Map<string, string>();
  const cache = new Map<string, string>();
  const range = (r: number, c: number, nr = 1, nc = 1) => {
    const api = {
      setFontWeight: () => api,
      setNumberFormat: () => api,
      setValue: (v: unknown) => {
        (cells[r - 1] ??= [])[c - 1] = String(v);
        return api;
      },
      setValues: (vs: unknown[][]) => {
        vs.forEach((line, i) => line.forEach((v, j) => ((cells[r - 1 + i] ??= [])[c - 1 + j] = String(v))));
        return api;
      },
      getDisplayValues: () => api.getValues(),
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cells[r - 1 + i]?.[c - 1 + j] ?? '')),
    };
    return api;
  };
  const width = () => Math.max(0, ...cells.map((l) => l.length));
  const sheet = {
    getLastRow: () => cells.length,
    getLastColumn: () => width(),
    appendRow: (line: unknown[]) => void cells.push(line.map(String)),
    setFrozenRows: () => {},
    deleteRows: (r: number, n: number) => void cells.splice(r - 1, n),
    getRange: range,
    getDataRange: () => ({ getDisplayValues: () => cells.map((l) => Array.from({ length: width() }, (_, j) => l[j] ?? '')) }),
  };
  const env = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => sheet, insertSheet: () => sheet }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => props.get(k) ?? null,
        setProperty: (k: string, v: string) => void props.set(k, v),
        deleteProperty: (k: string) => void props.delete(k),
      }),
    },
    CacheService: {
      getScriptCache: () => ({ get: (k: string) => cache.get(k) ?? null, put: (k: string, v: string) => void cache.set(k, v), remove: (k: string) => void cache.delete(k) }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      // Bytes com sinal, como no Apps Script.
      computeDigest: (_a: string, text: string) => (sha256Hex(text).match(/../g) ?? []).map((h) => ((parseInt(h, 16) + 128) % 256) - 128),
      getUuid: () => `sal-${props.size}-${Math.random()}`,
      formatDate: () => '17/12/2026 10:00:00',
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text: string) => ({ setMimeType: () => ({ text }) }) },
  };
  const names = Object.keys(env);
  const script = new Function(...names, `${sheetScript(token)}\nreturn { doPost: doPost, doGet: doGet, apagarSenhaDoPainel: apagarSenhaDoPainel };`)(
    ...names.map((n) => env[n as keyof typeof env]),
  ) as { doPost: (e: unknown) => { text: string }; doGet: () => { text: string }; apagarSenhaDoPainel: () => void };
  const post = (body: Record<string, unknown>) => JSON.parse(script.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  let offline = false;
  vi.stubGlobal('fetch', vi.fn(async (_url: unknown, init?: RequestInit) => {
    if (offline) throw new TypeError('Failed to fetch');
    return new Response(script.doPost({ postData: { contents: String(init?.body) } }).text);
  }));
  return { cells, props, cache, post, script, setOffline: (v: boolean) => (offline = v) };
}

const active = () => resolveActive({ config: DEFAULT_MASSA_CONFIG, events: DEFAULT_MASSA_EVENTS, surveys: DEFAULT_MASSA_SURVEYS })!;
const add = (phone: string, answers: MassaDraftAnswers, marketingOptIn = true) =>
  submitParticipation({ active: active(), phone, answers, consent: DEFAULT_MASSA_CONFIG.consent, marketingOptIn });

/** Três participações já na planilha: 2 de manhã/sertanejo, 1 à noite/rock. */
async function seed() {
  await add('45999110001', { 'q-periodo': ['q-periodo-o1'], 'q-conteudo': ['q-conteudo-o1'], 'q-estilo': ['q-estilo-o1'] });
  await add('45999110002', { 'q-periodo': ['q-periodo-o1'], 'q-conteudo': ['q-conteudo-o2'], 'q-estilo': ['q-estilo-o1'] }, false);
  await add('45988220003', { 'q-periodo': ['q-periodo-o3'], 'q-conteudo': ['q-conteudo-o1'], 'q-estilo': ['q-estilo-o4'] });
  expect((await syncPending(SYNC)).sent).toBe(3);
}

const PERIODO = 'Em qual período do dia você mais ouve rádio?';
const ESTILO = 'Qual estilo musical você mais gosta?';

beforeEach(async () => {
  await __resetDBForTests();
  __resetMassaForTests();
  window.location.hash = '';
  await loadMassa();
  await saveMassaConfig({ ...DEFAULT_MASSA_CONFIG, sync: SYNC });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('script da planilha: senha do dashboard', () => {
  it('sem senha definida ninguém lê; a primeira senha exige a senha de envio e nunca pode ser o PIN padrão', () => {
    const g = fakeGoogle();
    expect(g.post({ acao: 'painel', senha: PIN })).toEqual({ ok: false, erro: 'sem_senha' });
    expect(g.post({ acao: 'estado', token: SYNC.token })).toEqual({ ok: true, temSenha: false, versao: 3 });
    expect(g.post({ acao: 'estado', token: 'errada' })).toEqual({ ok: false, erro: 'senha' });
    expect(g.post({ acao: 'definirSenha', token: 'errada', nova: PIN })).toEqual({ ok: false, erro: 'senha' });
    expect(g.post({ acao: 'definirSenha', token: SYNC.token, nova: '1234' })).toEqual({ ok: false, erro: 'senha_padrao' });
    expect(g.post({ acao: 'definirSenha', token: SYNC.token, nova: 'abc' })).toEqual({ ok: false, erro: 'formato' });
    expect(g.post({ acao: 'definirSenha', token: SYNC.token, nova: PIN })).toEqual({ ok: true });
    // Guardada só como hash com sal.
    expect([...g.props.values()].join(' ')).not.toContain(PIN);
    expect(g.post({ acao: 'estado', token: SYNC.token }).temSenha).toBe(true);
    expect(g.post({ acao: 'painel', senha: PIN }).ok).toBe(true);
  });

  it('depois de definida, só troca quem sabe a senha atual (a senha de envio não basta)', () => {
    const g = fakeGoogle();
    g.post({ acao: 'definirSenha', token: SYNC.token, nova: PIN });
    expect(g.post({ acao: 'definirSenha', token: SYNC.token, nova: '777777' })).toEqual({ ok: false, erro: 'senha_painel' });
    expect(g.post({ acao: 'definirSenha', token: SYNC.token, atual: '000000', nova: '777777' })).toEqual({ ok: false, erro: 'senha_painel' });
    expect(g.post({ acao: 'definirSenha', atual: PIN, nova: '777777' })).toEqual({ ok: true });
    expect(g.post({ acao: 'painel', senha: PIN })).toEqual({ ok: false, erro: 'senha_painel' });
    expect(g.post({ acao: 'painel', senha: '777777' }).ok).toBe(true);
    // Pedir a mesma senha de novo não é erro.
    expect(g.post({ acao: 'definirSenha', nova: '777777' })).toEqual({ ok: true });
  });

  it('cinco senhas erradas bloqueiam até a senha certa; o dono da planilha consegue zerar', () => {
    const g = fakeGoogle();
    g.post({ acao: 'definirSenha', token: SYNC.token, nova: PIN });
    for (let i = 0; i < 5; i++) expect(g.post({ acao: 'painel', senha: '111111' })).toEqual({ ok: false, erro: 'senha_painel' });
    expect(g.post({ acao: 'painel', senha: PIN })).toEqual({ ok: false, erro: 'bloqueado' });
    expect(g.post({ acao: 'definirSenha', atual: PIN, nova: '777777' })).toEqual({ ok: false, erro: 'bloqueado' });
    g.cache.clear(); // passaram os 15 minutos
    expect(g.post({ acao: 'painel', senha: PIN }).ok).toBe(true);
    g.script.apagarSenhaDoPainel();
    expect(g.post({ acao: 'painel', senha: PIN })).toEqual({ ok: false, erro: 'sem_senha' });
  });

  it('o envio do totem continua igual e pedido malformado não derruba o script', () => {
    const g = fakeGoogle();
    expect(g.post({ token: 'errada', rows: [] })).toEqual({ ok: false, erro: 'senha' });
    expect(g.post({ token: SYNC.token, rows: [] })).toEqual({ ok: true, salvos: [] });
    expect(JSON.parse(g.script.doPost({ postData: { contents: 'não é json' } }).text)).toEqual({ ok: false, erro: 'formato' });
    expect(JSON.parse(g.script.doGet().text)).toEqual({ ok: true, app: 'Pesquisa Massa FM', versao: 3 });
  });
});

describe('dashboard: leitura da planilha', () => {
  it('lê o que os totens enviaram, com perguntas, telefone e aceite', async () => {
    const g = fakeGoogle();
    await seed();
    g.post({ acao: 'definirSenha', token: SYNC.token, nova: PIN });
    const data = await fetchDashboard(URL_OK, PIN);
    expect(data.rows).toHaveLength(3);
    expect(data.questions).toEqual([PERIODO, 'Qual tipo de conteúdo você mais gosta de ouvir na rádio?', ESTILO]);
    const row = data.rows.find((r) => r.phone === '(45) 99911-0002')!;
    expect(row).toMatchObject({ event: 'Evento Massa FM', survey: 'Pesquisa Massa FM', optIn: false, device: 'Totem 1' });
    expect(row.answers[PERIODO]).toEqual(['Manhã']);
    expect(row.time).toBeGreaterThan(0);
    expect(countToday(data.rows)).toBe(3);
    expect(totalsByDay(data.rows)).toHaveLength(1);
  });

  it('erros viram mensagens claras: senha, bloqueio, sem senha, sem internet e script antigo', async () => {
    const g = fakeGoogle();
    const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e as DashError).code);
    expect(await code(fetchDashboard(URL_OK, PIN))).toBe('sem_senha');
    expect(await code(fetchDashboard('', PIN))).toBe('sem_planilha');
    await setDashboardPassword(SYNC, '', PIN);
    expect(await dashboardHasPassword(SYNC)).toBe(true);
    expect(await code(fetchDashboard(URL_OK, '000000'))).toBe('senha');
    expect(await code(setDashboardPassword(SYNC, '000000', '777777'))).toBe('senha');
    expect(await code(setDashboardPassword(SYNC, PIN, '1234'))).toBe('senha_padrao');
    g.setOffline(true);
    expect(await code(fetchDashboard(URL_OK, PIN))).toBe('rede');
    await expect(dashboardHasPassword(SYNC)).rejects.toMatchObject({ code: 'rede' });

    // Planilha ainda com o script anterior: só conhece a senha de envio.
    vi.stubGlobal('fetch', vi.fn(async (_u: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify(body.token === SYNC.token ? { ok: true, salvos: [] } : { ok: false, erro: 'senha' }));
    }));
    expect(await code(fetchDashboard(URL_OK, PIN))).toBe('script_antigo');
    expect(await code(setDashboardPassword(SYNC, PIN, PIN))).toBe('script_antigo');
    expect(await dashboardHasPassword(SYNC)).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Entrar no Google</html>')));
    expect(await code(fetchDashboard(URL_OK, PIN))).toBe('outro');
  });

  it('filtros, busca, totais e CSV', () => {
    const { rows, questions } = parseSheet(
      ['id', 'data_hora', 'evento', 'pesquisa', 'telefone', 'aceita_comunicacoes', 'versao_consentimento', 'totem', 'recebido_em', 'Estilo', 'Sugestão'],
      [
        ['a', '15/12/2026, 09:10:00', 'Expo Toledo', 'P1', '(45) 99911-0001', 'sim', 'v1', 'T1', '', 'Sertanejo | Pop', 'Mais música'],
        ['b', '16/12/2026, 20:00:00', 'Expo Toledo', 'P1', '(45) 98822-0002', 'nao', 'v1', 'T1', '', 'Rock', ''],
        ['c', '16/12/2026, 21:30:00', 'Show de Verão', 'P2', '(anonimizado)', 'sim', 'v1', 'T2', '', 'Sertanejo', 'Promoções'],
        ['', '', '', '', '', '', '', '', '', '', ''],
      ],
    );
    expect(questions).toEqual(['Estilo', 'Sugestão']);
    expect(rows.map((r) => r.id)).toEqual(['c', 'b', 'a']); // mais recentes primeiro
    expect(parseSheetDate('15/12/2026, 09:10:00')).toBe(new Date(2026, 11, 15, 9, 10, 0).getTime());
    expect(parseSheetDate('texto')).toBe(0);

    const ids = (f: Parameters<typeof filterRows>[1]) => filterRows(rows, f).map((r) => r.id);
    expect(ids({ event: 'Expo Toledo' })).toEqual(['b', 'a']);
    expect(ids({ survey: 'P2' })).toEqual(['c']);
    expect(ids({ from: '2026-12-16' })).toEqual(['c', 'b']);
    expect(ids({ to: '2026-12-15' })).toEqual(['a']);
    expect(ids({ search: '98822' })).toEqual(['b']);
    expect(ids({ search: '(45) 9991' })).toEqual(['a']);
    expect(ids({ search: 'promocoes' })).toEqual(['c']); // sem acento e sem maiúsculas
    expect(ids({ search: 'verão' })).toEqual(['c']);
    expect(ids({ question: 'Estilo', answer: 'Sertanejo' })).toEqual(['c', 'a']);
    expect(ids({ question: 'Estilo', answer: 'Sertanejo', event: 'Expo Toledo' })).toEqual(['a']);

    const totals = totalsByQuestion(rows, questions);
    expect(totals[0]).toMatchObject({ question: 'Estilo', answered: 3, freeText: false });
    expect(totals[0].options).toEqual([{ label: 'Sertanejo', count: 2 }, { label: 'Pop', count: 1 }, { label: 'Rock', count: 1 }]);
    expect(totals[1].answered).toBe(2);
    expect(totalsByDay(rows)).toEqual([{ day: '2026-12-15', label: '15/12', count: 1 }, { day: '2026-12-16', label: '16/12', count: 2 }]);

    const csv = dashToCsv(filterRows(rows, { event: 'Expo Toledo' }), questions).split('\r\n');
    expect(csv[0]).toContain('data_hora;evento;pesquisa;telefone;aceita_comunicacoes;totem;Estilo;Sugestão');
    expect(csv).toHaveLength(3);
    expect(csv[2]).toBe('15/12/2026, 09:10:00;Expo Toledo;P1;(45) 99911-0001;sim;T1;Sertanejo | Pop;Mais música');
  });
});

describe('dashboard: tela', () => {
  async function enter(password = PIN) {
    window.location.hash = '#/dashboard';
    render(<App />);
    await screen.findByText('Resultados da pesquisa');
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
  }

  it('pede a senha e não mostra nenhum telefone antes dela', async () => {
    const g = fakeGoogle();
    await seed();
    g.post({ acao: 'definirSenha', token: SYNC.token, nova: PIN });
    await enter('000000');
    expect(await screen.findByText('Senha incorreta.')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('99911');
    expect(document.documentElement.classList.contains('kiosk')).toBe(false);
  });

  it('mostra totais, gráficos por pergunta e a lista; busca e clique na resposta filtram', async () => {
    const g = fakeGoogle();
    await seed();
    g.post({ acao: 'definirSenha', token: SYNC.token, nova: PIN });
    await enter();
    expect(await screen.findByText('Resultados — Pesquisa Massa FM')).toBeInTheDocument();
    expect(screen.getByTestId('tile-Participações')).toHaveTextContent('3');
    expect(screen.getByTestId('tile-Hoje')).toHaveTextContent('3');
    expect(screen.getByTestId('tile-Aceitam comunicações')).toHaveTextContent('2');
    expect(screen.getByText('Participantes (3)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Manhã/ })).toHaveTextContent('2 · 67%');
    expect(screen.getByRole('button', { name: /Rock/ })).toHaveTextContent('1 · 33%');

    // Clique na barra "Rock": a lista fica só com quem escolheu.
    fireEvent.click(screen.getByRole('button', { name: /Rock/ }));
    expect(screen.getByText('Participantes (1)')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('(45) 98822-0003')).toBeInTheDocument();
    expect(within(table).queryByText('(45) 99911-0001')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar o filtro de resposta' }));
    expect(screen.getByText('Participantes (3)')).toBeInTheDocument();

    // Busca por pedaço do telefone.
    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: '0002' } });
    expect(screen.getByText('Participantes (1)')).toBeInTheDocument();
    expect(screen.getByTestId('tile-Participações')).toHaveTextContent('1');
    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'nada disso' } });
    expect(screen.getByText('Nenhuma participação com esses filtros.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(screen.getByText('Participantes (3)')).toBeInTheDocument();

    // Participação nova aparece ao atualizar.
    await add('45977330004', { 'q-periodo': ['q-periodo-o2'], 'q-conteudo': ['q-conteudo-o1'], 'q-estilo': ['q-estilo-o2'] });
    await syncPending(SYNC);
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }));
    expect(await screen.findByText('Participantes (4)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sair/ }));
    expect(await screen.findByText('Resultados da pesquisa')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('99911');
  });

  it('se a senha for trocada com o dashboard aberto, a próxima atualização volta para a tela de senha', async () => {
    const g = fakeGoogle();
    await seed();
    g.post({ acao: 'definirSenha', token: SYNC.token, nova: PIN });
    await enter();
    await screen.findByText('Participantes (3)');
    g.post({ acao: 'definirSenha', atual: PIN, nova: '777777' });
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }));
    expect(await screen.findByText('Resultados da pesquisa')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('99911');
  });

  it('nenhum dado pessoal vai para o console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const g = fakeGoogle();
    await seed();
    g.post({ acao: 'definirSenha', token: SYNC.token, nova: PIN });
    await enter();
    await screen.findByText('Participantes (3)');
    const printed = JSON.stringify(spies.flatMap((s) => s.mock.calls));
    expect(printed).not.toMatch(/9991|9882|482915/);
  });
});

describe('painel: a senha do dashboard é o PIN do painel', () => {
  async function openAdmin(pin: string, section: string) {
    window.location.hash = '#/admin';
    render(<App />);
    await screen.findByText('Área administrativa');
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: pin } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    fireEvent.click(await screen.findByRole('button', { name: section }));
  }

  it('com o PIN padrão, o painel manda trocar antes e não ativa o dashboard', async () => {
    const g = fakeGoogle();
    await openAdmin('1234', 'Dashboard');
    expect(await screen.findByTestId('dash-state')).toHaveTextContent('ainda não tem senha');
    expect(screen.getByText(/PIN padrão \(1234\), que é público/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Usar o PIN deste painel/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('dash-link')).toHaveTextContent('#/dashboard');
    expect(g.props.size).toBe(0);
  });

  it('trocar o PIN em Segurança já ativa o dashboard com o PIN novo', async () => {
    const g = fakeGoogle();
    await openAdmin('1234', 'Segurança');
    fireEvent.change(screen.getByLabelText(/^Novo PIN/), { target: { value: PIN } });
    fireEvent.change(screen.getByLabelText('Confirmar novo PIN'), { target: { value: PIN } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar PIN' }));
    expect(await screen.findByText(/O dashboard de resultados passa a abrir com o novo PIN/)).toBeInTheDocument();
    expect(await verifyPin(PIN)).toBe(true);
    expect(g.post({ acao: 'painel', senha: PIN }).ok).toBe(true);

    // Segunda troca na mesma sessão: usa o PIN anterior como senha atual.
    fireEvent.change(screen.getByLabelText(/^Novo PIN/), { target: { value: '777777' } });
    fireEvent.change(screen.getByLabelText('Confirmar novo PIN'), { target: { value: '777777' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar PIN' }));
    await waitFor(() => expect(g.post({ acao: 'painel', senha: '777777' }).ok).toBe(true));
    expect(g.post({ acao: 'painel', senha: PIN }).ok).toBe(false);
  });

  it('PIN já trocado: um botão liga o dashboard ao PIN; senha diferente pede a atual', async () => {
    const g = fakeGoogle();
    await setPin(PIN);
    await openAdmin(PIN, 'Dashboard');
    expect(await screen.findByTestId('dash-state')).toHaveTextContent('ainda não tem senha');
    fireEvent.click(screen.getByRole('button', { name: /Usar o PIN deste painel/ }));
    expect(await screen.findByText(/o dashboard abre com o PIN deste painel/)).toBeInTheDocument();
    expect(screen.getByTestId('dash-state')).toHaveTextContent('protegido por senha');
    expect(g.post({ acao: 'painel', senha: PIN }).ok).toBe(true);

    // Outro totem deixou o dashboard com outra senha.
    g.post({ acao: 'definirSenha', atual: PIN, nova: '777777' });
    fireEvent.click(screen.getByRole('button', { name: /Usar o PIN deste painel/ }));
    expect(await screen.findByText(/O dashboard já tem outra senha/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Senha atual do dashboard/), { target: { value: '777777' } });
    fireEvent.click(screen.getByRole('button', { name: /Usar o PIN deste painel/ }));
    expect(await screen.findByText(/o dashboard abre com o PIN deste painel/)).toBeInTheDocument();
    expect(g.post({ acao: 'painel', senha: PIN }).ok).toBe(true);
  });

  it('sem internet, o PIN muda no aparelho e o painel avisa que o dashboard ficou com a senha antiga', async () => {
    const g = fakeGoogle();
    g.post({ acao: 'definirSenha', token: SYNC.token, nova: PIN });
    await setPin(PIN);
    await openAdmin(PIN, 'Segurança');
    g.setOffline(true);
    fireEvent.change(screen.getByLabelText(/^Novo PIN/), { target: { value: '777777' } });
    fireEvent.change(screen.getByLabelText('Confirmar novo PIN'), { target: { value: '777777' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar PIN' }));
    expect(await screen.findByText(/a senha do dashboard não mudou \(sem internet\)/)).toBeInTheDocument();
    expect(await verifyPin('777777')).toBe(true);
    expect(g.post({ acao: 'painel', senha: PIN }).ok).toBe(true);
  });
});

describe('dashboard: excluir um período', () => {
  const HEAD = ['id', 'data_hora', 'evento', 'pesquisa', 'telefone', 'aceita_comunicacoes', 'versao_consentimento', 'totem', 'recebido_em', 'Estilo'];
  const line = (id: string, when: string) => [id, when, 'Expo', 'P1', '(45) 99911-0001', 'sim', 'v1', 'T1', '', 'Rock'];
  /** Planilha com dias misturados (fora de ordem, como chegam de vários totens). */
  function filled() {
    const g = fakeGoogle();
    g.cells.push(HEAD, line('a', '14/12/2026, 09:00:00'), line('b', '15/12/2026, 00:00:00'), line('c', '16/12/2026, 23:59:59'), line('d', '17/12/2026, 08:00:00'),
      line('e', '15/12/2026, 12:00:00'), line('f', 'sem data'), line('g', '5/1/2027, 10:00:00'));
    g.post({ acao: 'definirSenha', token: SYNC.token, nova: PIN });
    return g;
  }
  const ids = (g: ReturnType<typeof fakeGoogle>) => g.cells.slice(1).map((l) => l[0]);
  const todayIso = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  it('o script apaga só as linhas do período (dias inteiros, inclusive) e exige a senha do painel', () => {
    const g = filled();
    expect(g.post({ acao: 'excluirPeriodo', senha: '000000', de: '2026-12-15', ate: '2026-12-16' })).toEqual({ ok: false, erro: 'senha_painel' });
    expect(g.post({ acao: 'excluirPeriodo', token: SYNC.token, de: '2026-12-15', ate: '2026-12-16' })).toEqual({ ok: false, erro: 'senha_painel' });
    expect(g.post({ acao: 'excluirPeriodo', senha: PIN, de: '2026-12-16', ate: '2026-12-15' })).toEqual({ ok: false, erro: 'periodo' });
    expect(g.post({ acao: 'excluirPeriodo', senha: PIN, de: '16/12/2026', ate: '' })).toEqual({ ok: false, erro: 'periodo' });
    expect(ids(g)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);

    expect(g.post({ acao: 'excluirPeriodo', senha: PIN, de: '2026-12-15', ate: '2026-12-16' })).toEqual({ ok: true, excluidos: 3 });
    expect(ids(g)).toEqual(['a', 'd', 'f', 'g']);
    expect(g.cells[0]).toEqual(HEAD); // o cabeçalho nunca sai
    expect(g.post({ acao: 'excluirPeriodo', senha: PIN, de: '2026-12-15', ate: '2026-12-16' })).toEqual({ ok: true, excluidos: 0 });
    // Dia e mês com um dígito também são reconhecidos; linha sem data nunca é apagada.
    expect(g.post({ acao: 'excluirPeriodo', senha: PIN, de: '2020-01-01', ate: '2030-12-31' })).toEqual({ ok: true, excluidos: 3 });
    expect(ids(g)).toEqual(['f']);
  });

  it('senhas erradas na exclusão também contam para o bloqueio', () => {
    const g = filled();
    for (let i = 0; i < 5; i++) g.post({ acao: 'excluirPeriodo', senha: '111111', de: '2026-12-15', ate: '2026-12-16' });
    expect(g.post({ acao: 'excluirPeriodo', senha: PIN, de: '2026-12-15', ate: '2026-12-16' })).toEqual({ ok: false, erro: 'bloqueado' });
    expect(ids(g)).toHaveLength(7);
  });

  it('pelo app: devolve quantas saíram; período inválido e script antigo viram erro sem apagar nada', async () => {
    const g = filled();
    const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e as DashError).code);
    expect(await code(deletePeriod(URL_OK, PIN, '2026-12-16', '2026-12-15'))).toBe('periodo');
    expect(await code(deletePeriod(URL_OK, PIN, '', '2026-12-15'))).toBe('periodo');
    expect(await code(deletePeriod(URL_OK, '000000', '2026-12-15', '2026-12-16'))).toBe('senha');
    expect(await deletePeriod(URL_OK, PIN, '2026-12-17', '2026-12-17')).toBe(1);
    expect(ids(g)).toEqual(['a', 'b', 'c', 'e', 'f', 'g']);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: false, erro: 'senha' }))));
    expect(await code(deletePeriod(URL_OK, PIN, '2026-12-15', '2026-12-16'))).toBe('script_antigo');
  });

  it('na tela: mostra quantas serão excluídas, pede a senha de novo e só então apaga', async () => {
    const g = fakeGoogle();
    await seed();
    g.post({ acao: 'definirSenha', token: SYNC.token, nova: PIN });
    window.location.hash = '#/dashboard';
    render(<App />);
    await screen.findByText('Resultados da pesquisa');
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: PIN } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await screen.findByText('Participantes (3)');

    const start = screen.getByRole('button', { name: /Excluir período/ });
    expect(start).toBeDisabled(); // sem datas, nada a excluir
    fireEvent.change(screen.getByLabelText('Excluir de'), { target: { value: '2020-01-01' } });
    fireEvent.change(screen.getByLabelText('Excluir até'), { target: { value: '2020-01-31' } });
    expect(screen.getByTestId('delete-count')).toHaveTextContent('Nenhuma participação de 01/01/2020 a 31/01/2020.');
    expect(start).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Excluir de'), { target: { value: todayIso() } });
    fireEvent.change(screen.getByLabelText('Excluir até'), { target: { value: todayIso() } });
    expect(screen.getByTestId('delete-count')).toHaveTextContent(/^3 participações do dia /);
    fireEvent.click(screen.getByRole('button', { name: /Excluir período/ }));
    // Nada foi apagado ainda: falta a senha.
    expect(g.cells).toHaveLength(4);
    const confirm = screen.getByRole('button', { name: 'Confirmar exclusão' });
    expect(confirm).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Senha do dashboard'), { target: { value: '000000' } });
    fireEvent.click(confirm);
    expect(await screen.findByText('Senha incorreta.')).toBeInTheDocument();
    expect(g.cells).toHaveLength(4);
    expect(screen.getByText('Participantes (3)')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Senha do dashboard'), { target: { value: PIN } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));
    expect(await screen.findByText('3 participações excluídas da planilha.')).toBeInTheDocument();
    expect(g.cells).toHaveLength(1);
    expect(await screen.findByText('A planilha ainda não recebeu nenhuma participação.')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('99911');
    // Os aparelhos mantêm a cópia local e não reenviam o que já foi confirmado.
    expect((await syncPending(SYNC)).sent).toBe(0);
    expect(g.cells).toHaveLength(1);
  });

  it('cancelar ou mudar as datas desiste da exclusão', async () => {
    const g = fakeGoogle();
    await seed();
    g.post({ acao: 'definirSenha', token: SYNC.token, nova: PIN });
    window.location.hash = '#/dashboard';
    render(<App />);
    await screen.findByText('Resultados da pesquisa');
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: PIN } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await screen.findByText('Participantes (3)');
    fireEvent.change(screen.getByLabelText('Excluir de'), { target: { value: todayIso() } });
    fireEvent.change(screen.getByLabelText('Excluir até'), { target: { value: todayIso() } });
    fireEvent.click(screen.getByRole('button', { name: /Excluir período/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByLabelText('Senha do dashboard')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Excluir período/ }));
    fireEvent.change(screen.getByLabelText('Excluir até'), { target: { value: '2030-01-01' } });
    expect(screen.queryByLabelText('Senha do dashboard')).not.toBeInTheDocument();
    expect(g.cells).toHaveLength(4);
  });
});
