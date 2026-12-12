import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { registerOfflineSW } from './pwa/register';
import './styles.css';

const el = document.getElementById('root');
if (!el) throw new Error('缺少 #root 容器');
registerOfflineSW();
createRoot(el).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
