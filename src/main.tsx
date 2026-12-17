import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { registerOfflineSW } from './pwa/register';
import './styles.css';
import { loadProfileAsync } from './storage/db';

const el = document.getElementById('root');
if (!el) throw new Error('缺少 #root 容器');
registerOfflineSW();
// IndexedDB 慢或被挡住时，最多等 1.5 秒就先进入游戏。
// 这时界面可能暂时显示初始豆，结算写库会先等档案读完再合并，不会用默认豆数覆盖旧档。
void Promise.race([loadProfileAsync(), new Promise((resolve) => setTimeout(resolve, 1500))]).then(() =>
  createRoot(el).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);
