import '@fontsource-variable/fraunces';
import '@fontsource-variable/manrope';
import '@fontsource/noto-nastaliq-urdu/400.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { ToastProvider } from './components/ui';
import { AuthProvider } from './lib/auth';
import { PrefsProvider } from './lib/i18n';
import { basename } from './lib/tenant';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PrefsProvider><ToastProvider><AuthProvider><BrowserRouter basename={basename}><App /></BrowserRouter></AuthProvider></ToastProvider></PrefsProvider>
  </StrictMode>,
);
