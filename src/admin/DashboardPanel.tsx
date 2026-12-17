import { useEffect, useState } from 'react';
import { BarChart3, Copy } from 'lucide-react';
import { Btn, Card, Field, Notice } from './ui';
import { QrCode } from '../components/QrCode';
import { useMassa } from '../core/store';
import { isSyncConfigured } from '../core/sync';
import { DEFAULT_PIN } from '../services/pin';
import { dashboardHasPassword, dashboardLink, DashError, setDashboardPassword } from '../core/dashboard';

type Msg = { tone: 'ok' | 'error' | 'warn'; text: string };

/** Seção do painel que mostra o link do dashboard e liga a senha dele ao PIN deste painel. */
export function DashboardPanel({ pin }: { pin: string }) {
  const { config } = useMassa();
  const configured = isSyncConfigured(config.sync);
  // undefined = consultando; null = planilha com script antigo.
  const [has, setHas] = useState<boolean | null | undefined>(undefined);
  const [current, setCurrent] = useState('');
  const [msg, setMsg] = useState<Msg | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = dashboardLink();

  useEffect(() => {
    if (!configured) return;
    let alive = true;
    dashboardHasPassword(config.sync)
      .then((v) => alive && setHas(v))
      .catch(() => alive && setMsg({ tone: 'warn', text: 'Sem internet: não foi possível consultar a planilha agora.' }));
    return () => {
      alive = false;
    };
  }, [configured, config.sync]);

  async function activate() {
    setBusy(true);
    setMsg(null);
    try {
      await setDashboardPassword(config.sync, current || pin, pin);
      setHas(true);
      setCurrent('');
      setMsg({ tone: 'ok', text: 'Pronto: o dashboard abre com o PIN deste painel.' });
    } catch (err) {
      const wrong = err instanceof DashError && err.code === 'senha';
      setMsg({
        tone: 'error',
        text: wrong
          ? 'O dashboard já tem outra senha. Informe a senha atual do dashboard no campo abaixo e tente de novo.'
          : err instanceof DashError
            ? err.message
            : 'Não foi possível definir a senha do dashboard.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Card title="Dashboard de resultados">
        <p className="text-sm leading-relaxed">
          Página para a equipe da rádio acompanhar as respostas de qualquer computador ou celular, com gráficos, busca e filtros. Ela lê a planilha
          do envio online e pede a <strong>mesma senha (PIN) deste painel</strong>.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <QrCode value={link} className="h-32 w-32 rounded-lg bg-white p-2" />
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <code className="break-all rounded-lg bg-bg px-3 py-2 text-sm" data-testid="dash-link">
              {link}
            </code>
            <div className="flex flex-wrap items-center gap-3">
              <a href="#/dashboard" className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-4 font-semibold text-bg">
                <BarChart3 className="h-4 w-4" aria-hidden="true" /> Abrir dashboard
              </a>
              <Btn
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                <Copy className="h-4 w-4" aria-hidden="true" /> Copiar link
              </Btn>
              {copied && <span className="text-sm font-semibold text-success">Link copiado.</span>}
            </div>
          </div>
        </div>
      </Card>

      <Card title="Senha do dashboard">
        {!configured ? (
          <Notice tone="warn">O envio online está desligado neste aparelho. O dashboard lê a planilha: configure-a em "Envio online".</Notice>
        ) : has === undefined ? (
          <p className="text-sm">Consultando a planilha…</p>
        ) : has === null ? (
          <Notice tone="warn">
            A planilha está com o script antigo, que só recebe participações. Em "Envio online", copie o script, cole no lugar do anterior em
            Extensões → Apps Script e use Implantar → Gerenciar implantações → Editar → Nova versão. Depois volte aqui.
          </Notice>
        ) : (
          <div className="grid gap-4">
            <p className="text-sm" data-testid="dash-state">
              {has ? 'O dashboard está protegido por senha.' : 'O dashboard ainda não tem senha: ninguém consegue abrir.'}
            </p>
            {pin === DEFAULT_PIN ? (
              <Notice tone="warn">
                Este painel ainda usa o PIN padrão ({DEFAULT_PIN}), que é público. Troque o PIN em Segurança: o novo PIN passa a valer também para o
                dashboard.
              </Notice>
            ) : (
              <>
                {has && (
                  <Field label="Senha atual do dashboard" hint="Só preencha se o dashboard estiver com uma senha diferente do PIN deste painel.">
                    <input type="password" inputMode="numeric" autoComplete="off" value={current} onChange={(e) => setCurrent(e.target.value.replace(/\D/g, ''))} />
                  </Field>
                )}
                <div>
                  <Btn tone="primary" onClick={() => void activate()} disabled={busy}>
                    Usar o PIN deste painel no dashboard
                  </Btn>
                </div>
              </>
            )}
            <ul className="list-disc space-y-1 pl-5 text-sm text-ink/80">
              <li>A senha é conferida pela planilha, no Google. Sem ela, os telefones não saem de lá.</li>
              <li>Ao trocar o PIN em Segurança, a senha do dashboard muda junto.</li>
              <li>Depois de 5 senhas erradas, o dashboard fica bloqueado por 15 minutos.</li>
              <li>Prefira um PIN de 6 dígitos ou mais: o link do dashboard é público.</li>
            </ul>
          </div>
        )}
      </Card>
    </div>
  );
}
