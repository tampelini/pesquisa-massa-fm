import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../App';
import { __resetDBForTests } from '../services/db';
import { DEFAULT_MASSA_CONFIG, layoutTexts } from '../core/defaults';
import { readableOn } from '../totem/MassaBrand';
import { __resetMassaForTests, getMassaConfig, listParticipants, loadMassa, mergeMassaConfig, saveMassaConfig } from '../core/store';

beforeEach(async () => {
  await __resetDBForTests();
  __resetMassaForTests();
  window.location.hash = '';
});

async function renderTotem() {
  render(<App />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'COMEÇAR' })).toBeEnabled());
}

async function useMulti(extra: Partial<typeof DEFAULT_MASSA_CONFIG> = {}) {
  await loadMassa();
  await saveMassaConfig({ ...DEFAULT_MASSA_CONFIG, layout: 'multi', ...extra });
}

describe('layout do totem', () => {
  it('o padrão é o layout Massa FM, e configuração antiga ou inválida cai nele', async () => {
    expect(DEFAULT_MASSA_CONFIG.layout).toBe('massa');
    expect(mergeMassaConfig({ title: 'Antiga' }).layout).toBe('massa');
    expect(mergeMassaConfig({ layout: 'outro' as never }).layout).toBe('massa');
    expect(mergeMassaConfig({ layout: 'multi' }).layout).toBe('multi');
    await renderTotem();
    expect(document.querySelector('.massa-root')).toHaveAttribute('data-layout', 'massa');
    expect(screen.queryByRole('img', { name: 'Multi FM 103.5' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('massa-secondary')).not.toBeInTheDocument();
  });

  it('Multi FM: logotipo da Multi em destaque, Massa FM num selo pequeno e a Faculdade no rodapé', async () => {
    await useMulti();
    await renderTotem();
    const root = document.querySelector('.massa-root')!;
    expect(root).toHaveAttribute('data-layout', 'multi');
    // As cores da Massa definidas no painel não entram no layout Multi.
    expect(root.getAttribute('style') ?? '').not.toContain('--m-');

    const multi = screen.getByRole('img', { name: 'Multi FM 103.5' });
    expect(multi).toHaveAttribute('src', './assets/logo-multi-fm.png');
    expect(multi.closest('a')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Participe da Pesquisa Multi FM' })).toBeInTheDocument();
    expect(document.title).toBe('Participe da Pesquisa Multi FM — Multi FM 103.5');

    // A Massa continua presente, discreta, com o logotipo oficial e o link do site.
    const massa = within(screen.getByTestId('massa-secondary')).getByRole('img', { name: 'Massa FM Toledo 98.5' });
    expect(massa).toHaveAttribute('src', './assets/logo-massa-fm-toledo.png');
    expect(massa.closest('a')).toHaveAttribute('href', 'https://massa.com.br/massa-fm-toledo/');
    expect(screen.getAllByRole('img', { name: 'Massa FM Toledo 98.5' })).toHaveLength(1);

    const footer = screen.getByTestId('massa-footer');
    expect(within(footer).getByRole('img', { name: 'Faculdade Donaduzzi' })).toBeInTheDocument();
    expect(within(footer).getByText(/Desenvolvido pela Faculdade Donaduzzi/)).toBeInTheDocument();
    expect(within(footer).getByTestId('massa-courses')).toBeInTheDocument();
  });

  it('Multi FM: a pesquisa funciona igual do início ao fim e grava a participação', async () => {
    await useMulti();
    await renderTotem();
    fireEvent.click(screen.getByRole('button', { name: 'COMEÇAR' }));
    fireEvent.change(await screen.findByLabelText(/Telefone com DDD/), { target: { value: '45999887766' } });
    // Nas demais telas: Multi no canto e o selo da Massa ao lado.
    expect(screen.getByRole('img', { name: 'Multi FM 103.5' })).toHaveAttribute('src', './assets/logo-multi-fm-horizontal.png');
    expect(screen.getByTestId('massa-badge')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('massa-consent'));
    fireEvent.click(screen.getByRole('button', { name: 'CONTINUAR' }));
    for (let i = 1; i <= 3; i++) {
      await screen.findByText(`Pergunta ${i} de 3`);
      fireEvent.click(within(screen.getByRole('radiogroup')).getAllByRole('radio')[0]);
      fireEvent.click(screen.getByRole('button', { name: i === 3 ? 'FINALIZAR' : 'CONTINUAR' }));
    }
    expect(await screen.findByText('Obrigado por participar!')).toBeInTheDocument();
    expect(screen.getByText('A Multi é mais você!')).toBeInTheDocument();
    expect(screen.queryByText(/ainda mais perto da Massa FM/)).not.toBeInTheDocument();
    expect(await listParticipants()).toHaveLength(1);
  });

  it('textos editados no painel valem nos dois layouts; só os de fábrica são trocados na Multi', async () => {
    expect(layoutTexts({ layout: 'massa', title: DEFAULT_MASSA_CONFIG.title, thanksText: DEFAULT_MASSA_CONFIG.thanksText })).toEqual({
      title: 'Participe da Pesquisa Massa FM',
      thanksText: DEFAULT_MASSA_CONFIG.thanksText,
    });
    expect(layoutTexts({ layout: 'multi', title: 'Pesquisa da Expo', thanksText: 'Valeu!' })).toEqual({ title: 'Pesquisa da Expo', thanksText: 'Valeu!' });
    await useMulti({ title: 'Pesquisa da Expo' });
    await renderTotem();
    expect(screen.getByRole('heading', { name: 'Pesquisa da Expo' })).toBeInTheDocument();
  });

  it('sem o site da rádio configurado, o selo da Massa não é link; logotipo enviado pelo painel aparece no selo', async () => {
    await useMulti({ stationUrl: '', logoMassa: 'data:image/png;base64,AAAA' });
    await renderTotem();
    const massa = screen.getByTestId('massa-badge');
    expect(massa).toHaveAttribute('src', 'data:image/png;base64,AAAA');
    expect(massa.closest('a')).toBeNull();
  });

  it('painel: escolhe o layout Multi FM, salva e o totem muda; dá para voltar ao padrão', async () => {
    window.location.hash = '#/admin';
    render(<App />);
    await screen.findByText('Área administrativa');
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Totem, textos e consentimento' }));

    const box = screen.getByLabelText(/Escolha o layout/) as HTMLSelectElement;
    expect(box.value).toBe('massa');
    expect(within(box).getAllByRole('option').map((o) => o.textContent)).toEqual(['Massa FM (padrão)', 'Multi FM', 'Outra marca (enviar logotipo)']);
    fireEvent.change(box, { target: { value: 'multi' } });
    expect(box.value).toBe('multi');
    expect(screen.getByRole('img', { name: 'Prévia do layout Multi FM' })).toHaveAttribute('src', './assets/logo-multi-fm-horizontal.png');
    // Nada muda no totem antes de salvar.
    expect(getMassaConfig().layout).toBe('massa');
    fireEvent.click(screen.getByRole('button', { name: /Salvar/ }));
    await waitFor(() => expect(getMassaConfig().layout).toBe('multi'));

    fireEvent.click(screen.getByRole('button', { name: /Sair e voltar ao totem/ }));
    await waitFor(() => expect(document.querySelector('.massa-root')).toHaveAttribute('data-layout', 'multi'));
    expect(screen.getByRole('img', { name: 'Multi FM 103.5' })).toBeInTheDocument();

    // A escolha fica gravada no aparelho.
    __resetMassaForTests();
    await loadMassa();
    expect(getMassaConfig().layout).toBe('multi');
    await saveMassaConfig({ ...getMassaConfig(), layout: 'massa' });
    await waitFor(() => expect(document.querySelector('.massa-root')).toHaveAttribute('data-layout', 'massa'));
  });

  it('outra marca: logotipo enviado em destaque, cores escolhidas, Massa no selo e Faculdade no rodapé', async () => {
    await useMulti({ layout: 'custom', custom: { name: 'Rádio Teste', logo: 'data:image/png;base64,BBBB', background: '#003322', accent: '#ffee00', text: '#ffffff' } });
    await renderTotem();
    const root = document.querySelector('.massa-root') as HTMLElement;
    expect(root).toHaveAttribute('data-layout', 'custom');
    expect(root.style.getPropertyValue('--m-bg')).toBe('#003322');
    expect(root.style.getPropertyValue('--m-accent')).toBe('#ffee00');
    // Botão claro recebe texto escuro, para continuar legível.
    expect(root.style.getPropertyValue('--m-on-accent')).toBe('#14183a');
    expect(screen.getByRole('img', { name: 'Rádio Teste' })).toHaveAttribute('src', 'data:image/png;base64,BBBB');
    expect(screen.getByRole('heading', { name: 'Participe da Pesquisa Rádio Teste' })).toBeInTheDocument();
    expect(document.title).toBe('Participe da Pesquisa Rádio Teste — Rádio Teste');
    expect(within(screen.getByTestId('massa-secondary')).getByRole('img', { name: 'Massa FM Toledo 98.5' })).toBeInTheDocument();
    expect(within(screen.getByTestId('massa-footer')).getByRole('img', { name: 'Faculdade Donaduzzi' })).toBeInTheDocument();
    expect(readableOn('#02194b')).toBe('#ffffff');
    expect(mergeMassaConfig({ layout: 'custom' }).custom).toEqual(DEFAULT_MASSA_CONFIG.custom);
  });

  it('painel: outra marca exige o logotipo; depois de enviar o arquivo, salva e o totem usa', async () => {
    window.location.hash = '#/admin';
    render(<App />);
    await screen.findByText('Área administrativa');
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Totem, textos e consentimento' }));

    expect(screen.queryByTestId('custom-layout')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Escolha o layout/), { target: { value: 'custom' } });
    const custom = screen.getByTestId('custom-layout');
    fireEvent.click(screen.getByRole('button', { name: /Salvar/ }));
    expect(await screen.findByText(/Envie o logotipo da outra marca ou escolha outro layout/)).toBeInTheDocument();
    expect(getMassaConfig().layout).toBe('massa');

    fireEvent.change(within(custom).getByLabelText(/Nome da marca/), { target: { value: ' Rádio Nova ' } });
    fireEvent.change(within(custom).getByLabelText('Cor de fundo das telas'), { target: { value: '#112233' } });
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' });
    fireEvent.change(within(custom).getByLabelText('Enviar Logotipo da outra marca'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole('img', { name: 'Prévia do layout Rádio Nova' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar layout' }));
    expect(await screen.findByText(/Layout salvo/)).toBeInTheDocument();
    await waitFor(() => expect(getMassaConfig().layout).toBe('custom'));
    expect(getMassaConfig().custom).toMatchObject({ name: 'Rádio Nova', background: '#112233' });
    expect(getMassaConfig().custom.logo).toMatch(/^data:image\/png;base64,/);

    fireEvent.click(screen.getByRole('button', { name: /Sair e voltar ao totem/ }));
    await waitFor(() => expect(document.querySelector('.massa-root')).toHaveAttribute('data-layout', 'custom'));
    expect(screen.getByTestId('custom-logo')).toHaveAttribute('alt', 'Rádio Nova');
  });
});
