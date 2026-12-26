import '@fontsource-variable/manrope';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import '@fontsource/pixelify-sans/500.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import { Os } from './desktop/Os';
import './styles/base.css';
import './styles/desktop.css';
import './styles/apps.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Os />
    <Analytics />
  </StrictMode>,
);
