/**
 * 发牌动画 + 牌山展示组件
 */
import React from 'react';
import { WallSegment } from '../core/types';
import { Gender } from '../core/NamePool';

// ===== 牌山展示 =====
export function WallDisplay({ wallSegments, dealerIndex }: {
  wallSegments: WallSegment[];
  dealerIndex: number;
}) {
  if (!wallSegments || wallSegments.length === 0) return null;

  return (
    <div className="wall-display">
      <div className="wall-side wall-top-row">
        {wallSegments[2]?.stacks.map((_, i) => (
          <div key={i} className="wall-stack">
            <div className="wall-tile-mini" />
            <div className="wall-tile-mini wall-tile-bottom" />
          </div>
        ))}
      </div>
      <div className="wall-middle-row">
        <div className="wall-side wall-left-col">
          {wallSegments[3]?.stacks.map((_, i) => (
            <div key={i} className="wall-stack-v">
              <div className="wall-tile-mini" />
              <div className="wall-tile-mini wall-tile-bottom" />
            </div>
          ))}
        </div>
        <div className="wall-center-space" />
        <div className="wall-side wall-right-col">
          {wallSegments[1]?.stacks.map((_, i) => (
            <div key={i} className="wall-stack-v">
              <div className="wall-tile-mini" />
              <div className="wall-tile-mini wall-tile-bottom" />
            </div>
          ))}
        </div>
      </div>
      <div className="wall-side wall-bottom-row">
        {wallSegments[0]?.stacks.map((_, i) => (
          <div key={i} className="wall-stack">
            <div className="wall-tile-mini" />
            <div className="wall-tile-mini wall-tile-bottom" />
          </div>
        ))}
      </div>
    </div>
  );
}

// ===== 发牌动画 =====
export function DealingAnimation({ progress, dealerIndex, playerNames }: {
  progress: number;
  dealerIndex: number;
  playerNames: { name: string; gender: Gender }[];
}) {
  const round = Math.min(Math.floor(progress * 17), 16);
  const roundPhase = round < 12 ? `第${Math.floor(round / 4) + 1}轮抓牌` :
                     round < 16 ? '跳牌中' : '发牌完成';

  const genderIcon = (g: Gender) => g === 'female' ? '👩' : '👨';

  return (
    <div className="dealing-overlay">
      <div className="dealing-card">
        <h3>🀄 正在发牌...</h3>
        <div className="dealing-progress-bar">
          <div className="dealing-progress-fill" style={{ width: `${progress * 100}%` }} />
        </div>
        <div className="dealing-phase">{roundPhase}</div>
        <div className="dealing-hands">
          {[0, 1, 2, 3].map(offset => {
            const pIdx = (dealerIndex + offset) % 4;
            const isDealer = pIdx === dealerIndex;
            const maxCards = isDealer ? 14 : 13;
            const currentCards = Math.min(Math.floor(progress * maxCards * 1.2), maxCards);
            const pInfo = playerNames[pIdx];
            return (
              <div key={pIdx} className={`dealing-player ${isDealer ? 'is-dealer' : ''}`}>
                <span className="dealing-player-label">
                  {pInfo ? `${genderIcon(pInfo.gender)} ${pInfo.name}` : (pIdx === 0 ? '👤 你' : `🤖 AI-${pIdx}`)}
                  {isDealer ? ' 🎯庄' : ''}
                </span>
                <div className="dealing-tiles-row">
                  {Array.from({ length: currentCards }).map((_, i) => (
                    <div key={i} className="dealing-tile-mini" style={{
                      animationDelay: `${i * 0.05}s`,
                    }} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
