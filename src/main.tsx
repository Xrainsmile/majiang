import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { registerOfflineSW } from './pwa/register';
import './styles.css';
import { loadProfileAsync } from './storage/db';

const el = document.getElementById('root');
if (!el) throw new Error('缺少 #root 容器');
registerOfflineSW();
// IndexedDB 被其他标签页阻塞时仍可进入游戏。
void Promise.race([loadProfileAsync(), new Promise(resolve => setTimeout(resolve, 1500))])
  .then(() => createRoot(el).render(
  <StrictMode>
    <App />
  </StrictMode>,
  ));
