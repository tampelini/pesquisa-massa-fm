import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Fontes empacotadas localmente (funcionam offline).
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/sora/600.css';
import '@fontsource/sora/700.css';
import '@fontsource/sora/800.css';
// Tipografia da marca Multi FM (layout alternativo do totem).
import '@fontsource/nunito/800.css';
import '@fontsource/nunito/900.css';
import '@fontsource/figtree/500.css';
import '@fontsource/figtree/600.css';
import '@fontsource/figtree/700.css';
import './styles/index.css';
import App from './App';
import { registerPWA } from './services/pwa';


createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

void registerPWA();
