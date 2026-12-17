import type { MassaConfig, MassaEvent, MassaQuestion, MassaSurvey, MassaSyncConfig } from './types';

const single = (id: string, prompt: string, options: string[]): MassaQuestion => ({
  id,
  prompt,
  type: 'single',
  required: true,
  active: true,
  options: options.map((text, i) => ({ id: `${id}-o${i + 1}`, text })),
});

// Perguntas iniciais de exemplo: tudo é editável no painel administrativo.
export const DEFAULT_MASSA_SURVEYS: MassaSurvey[] = [
  {
    id: 'pesquisa-padrao',
    name: 'Pesquisa Massa FM',
    questions: [
      single('q-periodo', 'Em qual período do dia você mais ouve rádio?', ['Manhã', 'Tarde', 'Noite', 'Não tenho horário definido']),
      single('q-conteudo', 'Qual tipo de conteúdo você mais gosta de ouvir na rádio?', ['Música', 'Notícias', 'Entretenimento', 'Promoções', 'Esportes']),
      single('q-estilo', 'Qual estilo musical você mais gosta?', ['Sertanejo', 'Pop', 'Pagode', 'Rock', 'Eletrônica', 'Outro']),
    ],
  },
];

export const DEFAULT_MASSA_EVENTS: MassaEvent[] = [
  {
    id: 'evento-padrao',
    name: 'Evento Massa FM',
    description: '',
    location: '',
    startDate: '',
    endDate: '',
    active: true,
    surveyId: 'pesquisa-padrao',
  },
];

/**
 * Envio online pré-configurado. O endereço e a senha da planilha não ficam no
 * código-fonte: entram na geração do app pelas variáveis VITE_SYNC_URL e
 * VITE_SYNC_TOKEN (arquivo .env.local na máquina, "secrets" no GitHub Actions).
 * Sem elas, o envio vem desligado e é configurado no painel.
 *
 * Atenção: o que entra na geração vai dentro do site e do APK publicados; quem
 * inspecionar o app consegue extrair os dois valores e gravar na planilha (não ler).
 */
export function preconfiguredSync(env: { VITE_SYNC_URL?: string; VITE_SYNC_TOKEN?: string }): MassaSyncConfig {
  const url = (env.VITE_SYNC_URL ?? '').trim();
  const token = (env.VITE_SYNC_TOKEN ?? '').trim();
  const ready = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) && token.length >= 8;
  return ready ? { enabled: true, url, token, device: '' } : { enabled: false, url: '', token: '', device: '' };
}

// Cores lidas do logotipo oficial da Massa FM Toledo 98.5: azul do "98.5", roxo do
// nome e dos fones, laranja do fundo. O vermelho é usado só em avisos de erro.
export const DEFAULT_MASSA_COLORS = { blue: '#0059db', navy: '#732281', yellow: '#f7a819', red: '#ba1523' };

/** Logotipo da Faculdade Donaduzzi, usado nos créditos (embutido no app). */
export const FACULTY_LOGO = './assets/logo-donaduzzi.png';

/** Logotipo oficial enviado pela rádio, embutido no app (funciona offline). */
export const DEFAULT_MASSA_LOGO = './assets/logo-massa-fm-toledo.png';

/** Logotipos da Multi FM, recortados da marca aprovada (versões para fundo azul). */
export const MULTI_LOGO = './assets/logo-multi-fm.png';
export const MULTI_LOGO_HORIZONTAL = './assets/logo-multi-fm-horizontal.png';
export const MULTI_STATION_NAME = 'Multi FM 103.5';
/** Cores principais da marca Multi FM (Azul Multi, Laranja Energia e Sea White). */
export const MULTI_COLORS = { navy: '#02194B', orange: '#FF4800', seaWhite: '#D7F2FA' } as const;

export const DEFAULT_MASSA_CONFIG: MassaConfig = {
  layout: 'massa',
  custom: { name: '', logo: '', background: '#14183a', accent: '#f7a819', text: '#ffffff' },
  activeEventId: 'evento-padrao',
  stationName: 'Massa FM Toledo 98.5',
  stationUrl: 'https://massa.com.br/massa-fm-toledo/',
  title: 'Participe da Pesquisa Massa FM',
  intro: 'É rapidinho: leva menos de um minuto!',
  thanksTitle: 'Obrigado por participar!',
  thanksText: 'Agora você está ainda mais perto da Massa FM Toledo.',
  idleSeconds: 60,
  thanksSeconds: 6,
  logoMassa: '',
  colors: DEFAULT_MASSA_COLORS,
  credit: 'Desenvolvido pela Faculdade Donaduzzi — Curso de Ciência de Dados e Inteligência Artificial.',
  creditUrl: 'https://tampelini.github.io/cd-ia-donaduzzi/',
  // Cursos de graduação e páginas de cada um, como listados em
  // faculdadedonaduzzi.com.br/cursos-de-graduacao (conferidos em novembro de 2026).
  coursesUrl: 'https://faculdadedonaduzzi.com.br/cursos-de-graduacao/',
  courses: [
    { name: 'Administração', url: 'https://faculdadedonaduzzi.com.br/graduacao-administracao/' },
    { name: 'Análise e Desenvolvimento de Sistemas', url: 'https://faculdadedonaduzzi.com.br/graduacao-analise-e-desenvolvimento-de-sistemas/' },
    { name: 'Ciência de Dados', url: 'https://faculdadedonaduzzi.com.br/graduacao-ciencia-de-dados/' },
    { name: 'Direito', url: 'https://faculdadedonaduzzi.com.br/graduacao-em-direito/' },
    { name: 'Engenharia de Bioprocessos e Biotecnologia', url: 'https://faculdadedonaduzzi.com.br/graduacao-engenharia-de-bioprocessos/' },
    { name: 'Engenharia de Software', url: 'https://faculdadedonaduzzi.com.br/graduacao-engenharia-de-software/' },
    { name: 'Farmácia', url: 'https://faculdadedonaduzzi.com.br/graduacao-farmacia/' },
    { name: 'Inteligência Artificial', url: 'https://faculdadedonaduzzi.com.br/inteligencia-artificial/' },
    { name: 'Pedagogia', url: 'https://faculdadedonaduzzi.com.br/graduacao-em-pedagogia/' },
    { name: 'Psicologia', url: 'https://faculdadedonaduzzi.com.br/graduacao-em-psicologia/' },
  ],
  consent: {
    version: 'v1',
    requiredText:
      'Declaro que li e concordo com o regulamento e com a Política de Privacidade. Autorizo o tratamento dos meus dados para participação nesta ação, validação do cadastro e contato caso eu seja selecionado em uma promoção.',
    optionalText: 'Quero receber novidades, promoções e comunicações da Massa FM Toledo pelo telefone ou WhatsApp informado.',
    privacyLabel: 'Política de Privacidade',
    privacyUrl: 'https://massa.com.br/politica-de-privacidade-grupo-massa/',
    regulationLabel: 'Regulamento',
    regulationUrl: '',
  },
  // Ligado de fábrica só se a planilha foi informada na geração do app; senão, configura-se no painel.
  sync: preconfiguredSync(import.meta.env),
};

/**
 * Textos das telas conforme o layout. No layout Multi FM, os textos de fábrica que
 * citam a Massa FM dão lugar aos da Multi; textos editados no painel valem sempre.
 */
export function layoutTexts(config: Pick<MassaConfig, 'layout' | 'title' | 'thanksText'> & { custom?: { name: string } }): { title: string; thanksText: string } {
  if (config.layout === 'custom') {
    const name = config.custom?.name.trim() ?? '';
    return {
      title: config.title === DEFAULT_MASSA_CONFIG.title ? (name ? `Participe da Pesquisa ${name}` : 'Participe da pesquisa') : config.title,
      thanksText: config.thanksText === DEFAULT_MASSA_CONFIG.thanksText ? 'Sua opinião é muito importante.' : config.thanksText,
    };
  }
  if (config.layout !== 'multi') return { title: config.title, thanksText: config.thanksText };
  return {
    title: config.title === DEFAULT_MASSA_CONFIG.title ? 'Participe da Pesquisa Multi FM' : config.title,
    thanksText: config.thanksText === DEFAULT_MASSA_CONFIG.thanksText ? 'A Multi é mais você!' : config.thanksText,
  };
}

/** Nome da marca em destaque no layout escolhido (título da aba e textos alternativos). */
export function layoutStationName(config: Pick<MassaConfig, 'layout' | 'stationName' | 'custom'>): string {
  if (config.layout === 'multi') return MULTI_STATION_NAME;
  if (config.layout === 'custom') return config.custom.name.trim() || config.stationName;
  return config.stationName;
}
