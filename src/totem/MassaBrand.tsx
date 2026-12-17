import type { CSSProperties } from 'react';
import { openExternal } from '../services/externalLink';
import { isWebUrl } from '../core/validation';
import { DEFAULT_MASSA_LOGO, FACULTY_LOGO, MULTI_LOGO, MULTI_LOGO_HORIZONTAL, MULTI_STATION_NAME } from '../core/defaults';
import type { MassaConfig, MassaCourse } from '../core/types';

/** Luminância relativa (0 = preto, 1 = branco) de uma cor #rrggbb. */
export function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
}

/** Texto legível sobre a cor dada: branco ou tinta escura, o que tiver mais contraste. */
export const readableOn = (hex: string) => (luminance(hex) > 0.4 ? '#14183a' : '#ffffff');

/** Variáveis CSS com as cores do layout em uso. */
export function massaThemeStyle(config: MassaConfig): CSSProperties | undefined {
  // Multi FM: cores fixas da marca aprovada (ficam no CSS).
  if (config.layout === 'multi') return undefined;
  if (config.layout === 'custom') {
    const { background, accent, text } = config.custom;
    return {
      '--m-bg': background,
      '--m-ink': text,
      '--m-title': text,
      '--m-accent': accent,
      '--m-on-accent': readableOn(accent),
      // Seleção e barra de progresso ficam sobre cartões brancos: cor clara demais vira tinta escura.
      '--m-blue': luminance(accent) > 0.55 ? '#14183a' : accent,
      '--m-navy': '#14183a',
      '--m-confetti': text,
    } as CSSProperties;
  }
  return {
    '--m-blue': config.colors.blue,
    '--m-navy': config.colors.navy,
    '--m-yellow': config.colors.yellow,
    '--m-red': config.colors.red,
  } as CSSProperties;
}

/**
 * Logotipo da Massa FM Toledo 98.5. O arquivo oficial embutido é um quadrado com o
 * fundo laranja da marca, a mesma cor do fundo da tela: aparece inteiro, sem recorte
 * nem distorção, fundido ao fundo. Um arquivo enviado pelo painel substitui o
 * embutido e é exibido como veio.
 */
export function MassaLogo({ config, size = 'lg' }: { config: MassaConfig; size?: 'sm' | 'lg' }) {
  const img = config.logoMassa ? (
    <img
      src={config.logoMassa}
      alt={config.stationName}
      className={`${size === 'lg' ? 'h-[13rem] max-w-[24rem] landscape:h-[15rem]' : 'h-[3.6rem] max-w-[9rem]'} w-auto object-contain`}
    />
  ) : (
    <img
      src={DEFAULT_MASSA_LOGO}
      alt={config.stationName}
      width={512}
      height={512}
      className={size === 'lg' ? 'h-[24rem] w-[24rem] object-contain landscape:h-[22rem] landscape:w-[22rem]' : 'h-[5rem] w-[5rem] object-contain'}
    />
  );
  // Só o logotipo pequeno (canto superior das telas) leva ao site da rádio: o grande,
  // da tela inicial, fica sem link para ninguém sair da pesquisa sem querer.
  const url = config.stationUrl.trim();
  if (size !== 'sm' || !isWebUrl(url)) return img;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${config.stationName}: visite o site da rádio (abre em outra aba)`}
      onClick={(e) => {
        e.preventDefault();
        void openExternal(url);
      }}
      className="inline-flex rounded-xl transition-transform active:scale-95"
    >
      {img}
    </a>
  );
}

/**
 * Logotipo da Multi FM (layout Multi FM): o empilhado em destaque na tela inicial e
 * o horizontal no canto das demais telas. São os arquivos da marca aprovada, na
 * versão para fundo azul, sem alteração de cor ou proporção.
 */
export function MultiLogo({ size = 'lg' }: { size?: 'sm' | 'lg' }) {
  return size === 'lg' ? (
    <img src={MULTI_LOGO} alt={MULTI_STATION_NAME} width={940} height={570} className="h-auto w-[24rem] max-w-full object-contain landscape:w-[22rem]" />
  ) : (
    <img src={MULTI_LOGO_HORIZONTAL} alt={MULTI_STATION_NAME} width={1048} height={402} className="h-[2.8rem] w-auto shrink-0 object-contain" />
  );
}

/**
 * Logotipo em destaque conforme o layout: Massa FM, Multi FM ou o da outra marca,
 * enviado pelo painel e exibido como veio, sem distorção.
 */
export function HeroLogo({ config, size = 'lg' }: { config: MassaConfig; size?: 'sm' | 'lg' }) {
  if (config.layout === 'multi') return <MultiLogo size={size} />;
  if (config.layout !== 'custom') return <MassaLogo config={config} size={size} />;
  const name = config.custom.name.trim();
  if (!config.custom.logo) {
    return <span className={`font-display font-extrabold text-[color:var(--m-title)] ${size === 'lg' ? 'text-[3rem]' : 'text-[1.4rem]'}`}>{name}</span>;
  }
  return (
    <img
      src={config.custom.logo}
      alt={name || 'Logotipo'}
      data-testid="custom-logo"
      className={size === 'lg' ? 'max-h-[17rem] w-auto max-w-[min(24rem,100%)] object-contain landscape:max-w-[min(22rem,100%)]' : 'h-[2.8rem] w-auto max-w-[10rem] shrink-0 object-contain'}
    />
  );
}

/**
 * A Massa FM nos layouts Multi FM e de outra marca: presença discreta, num selo pequeno com o logotipo
 * oficial (ou o enviado pelo painel). Com o site configurado, o selo leva a ele.
 */
export function MassaBadge({ config, size = 'md' }: { config: MassaConfig; size?: 'sm' | 'md' }) {
  const box = size === 'md' ? 'h-[4.6rem] w-[4.6rem]' : 'h-[max(3rem,48px)] w-[max(3rem,48px)]';
  const img = (
    <img
      src={config.logoMassa || DEFAULT_MASSA_LOGO}
      alt={config.stationName}
      data-testid="massa-badge"
      className={`${box} shrink-0 rounded-[0.9rem] object-contain ${config.logoMassa ? 'bg-white p-[0.25rem]' : ''}`}
    />
  );
  const url = config.stationUrl.trim();
  if (!isWebUrl(url)) return img;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${config.stationName}: visite o site da rádio (abre em outra aba)`}
      onClick={(e) => {
        e.preventDefault();
        void openExternal(url);
      }}
      className="inline-flex shrink-0 rounded-[0.9rem] transition-transform active:scale-95"
    >
      {img}
    </a>
  );
}

/**
 * Logotipo da Faculdade Donaduzzi dos créditos. Com um link configurado, tocar nele
 * abre a página do curso em outra aba (no APK, no navegador do aparelho), sem fechar
 * a pesquisa.
 */
export function FacultyCreditLogo({ config, imgClass, linkClass = '' }: { config: MassaConfig; imgClass: string; linkClass?: string }) {
  const logo = <img src={FACULTY_LOGO} alt="Faculdade Donaduzzi" className={imgClass} />;
  const url = config.creditUrl.trim();
  if (!isWebUrl(url)) return logo;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Faculdade Donaduzzi: conheça o curso de Ciência de Dados e Inteligência Artificial (abre o site em outra aba)"
      onClick={(e) => {
        // Abre por código: funciona no APK e quando a nova aba é bloqueada.
        e.preventDefault();
        void openExternal(url);
      }}
      className={`inline-flex items-center justify-center rounded-lg transition-transform active:scale-95 ${linkClass}`}
    >
      {logo}
    </a>
  );
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Cursos citados no crédito (ex.: Ciência de Dados e Inteligência Artificial) ganham destaque na faixa. */
export function highlightedCourses(config: Pick<MassaConfig, 'courses' | 'credit'>): Set<string> {
  const credit = fold(config.credit);
  return new Set(config.courses.map((c) => c.name.trim()).filter((name) => name && credit.includes(fold(name))));
}

/**
 * Crédito de desenvolvimento. O trecho depois do travessão (o curso responsável)
 * aparece em negrito e na cor da marca, para ficar em evidência.
 */
export function CreditText({ credit, className = '' }: { credit: string; className?: string }) {
  const cut = credit.indexOf(' — ');
  if (cut === -1) return <p className={className}>{credit}</p>;
  return (
    <p className={className}>
      {credit.slice(0, cut)} — <strong className="font-extrabold text-[#732281]">{credit.slice(cut + 3)}</strong>
    </p>
  );
}

/**
 * Faixa com os cursos da Faculdade correndo de lado. O conteúdo é repetido uma
 * vez para a rolagem não ter emenda; leitores de tela recebem a lista uma só vez.
 */
function CoursesTicker({ config }: { config: MassaConfig }) {
  const courses: MassaCourse[] = config.courses.map((c) => ({ name: c.name.trim(), url: c.url.trim() })).filter((c) => c.name);
  if (!courses.length) return null;
  const featured = highlightedCourses(config);
  const title = 'Cursos da Faculdade Donaduzzi';

  // Cada item abre a página do curso em outra aba (no APK, no navegador do aparelho).
  // A cópia que fecha a emenda da rolagem também é tocável, mas fica fora da leitura de tela e do teclado.
  const item = (label: string, url: string, className: string, hidden: boolean) =>
    isWebUrl(url) ? (
      <a
        key={label}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        tabIndex={hidden ? -1 : undefined}
        aria-label={hidden ? undefined : `${label} (abre o site em outra aba)`}
        onClick={(e) => {
          e.preventDefault();
          e.currentTarget.blur();
          void openExternal(url);
        }}
        className={`massa-ticker-item ${className}`}
      >
        {label}
      </a>
    ) : (
      <span key={label} className={`massa-ticker-item ${className}`}>
        {label}
      </span>
    );

  const run = (hidden: boolean) => (
    <span className="massa-ticker-run" aria-hidden={hidden || undefined}>
      {item(title, config.coursesUrl.trim(), 'massa-ticker-title', hidden)}
      {courses.map((c) => item(c.name, c.url, featured.has(c.name) ? 'massa-ticker-featured' : '', hidden))}
    </span>
  );
  return (
    <div className="massa-ticker" data-testid="massa-courses" role="group" aria-label={title}>
      {/* A velocidade acompanha o tamanho da lista: cerca de 4 s por curso. Ela corre sempre, mesmo durante e depois do toque. */}
      <div className="massa-ticker-track" style={{ animationDuration: `${Math.max(20, courses.length * 4)}s` }}>
        {run(false)}
        {run(true)}
      </div>
    </div>
  );
}

/**
 * Rodapé institucional das telas públicas: logotipo da Faculdade Donaduzzi, o
 * crédito do curso responsável e a faixa com os cursos. Pequeno, para não
 * competir com a Massa FM.
 */
export function MassaFooter({ config, className = '' }: { config: MassaConfig; className?: string }) {
  return (
    <footer data-testid="massa-footer" className={`flex shrink-0 flex-col bg-white text-[#14183a] ${className}`}>
      <div className="flex flex-wrap items-center justify-center gap-x-[1.2rem] gap-y-[0.1rem] px-[1.2rem] py-[0.2rem]">
        {/* Área de toque de pelo menos 48 px, mesmo com o logotipo pequeno. */}
        <FacultyCreditLogo config={config} imgClass="h-[1.6rem] w-auto max-w-[7rem] object-contain" linkClass="min-h-[max(2.4rem,48px)] px-[0.6rem]" />
        <CreditText credit={config.credit} className="text-center text-[0.72rem] font-medium leading-snug text-[#14183a]/85" />
      </div>
      <CoursesTicker config={config} />
    </footer>
  );
}
