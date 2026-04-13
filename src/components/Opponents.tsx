/**
 * 对手展示组件 — 顶部（横排）和侧面（竖排）
 */
import React from 'react';
import { TileCode, Suit } from '../core/types';
import { Gender } from '../core/NamePool';
import { TileDisplay, TileBack } from './Tiles';

interface OpponentPlayerInfo {
  index: number;
  handSize: number;
  melds: any[];
  discards: TileCode[];
  queMen: Suit | null;
  isHu: boolean;
  score: number;
  name: string;
  gender: Gender;
  dialect: string;
}

// ===== 对面玩家（顶部，横排） =====
export function OpponentTop({ player, isCurrent, isDealer, aiTag }: {
  player: OpponentPlayerInfo;
  isCurrent: boolean;
  isDealer: boolean;
  aiTag?: React.ReactNode;
}) {
  if (!player) return null;
  const icon = player.gender === 'female' ? '👩' : '👨';
  return (
    <div className={`opponent-info ${isCurrent ? 'is-current' : ''} ${player.isHu ? 'is-hu' : ''}`}>
      <div className="opponent-header">
        <span className="opponent-name">{icon} {player.name}</span>
        {aiTag}
        {isDealer && <span className="dealer-badge-small">庄</span>}
        <span className="opponent-score">💰{player.score}</span>
        {player.isHu && <span className="hu-badge-small">胡</span>}
        {isCurrent && <span className="turn-indicator">◀</span>}
      </div>
      <div className="opponent-hand-row">
        {Array.from({ length: Math.min(player.handSize, 13) }).map((_, i) => (
          <TileBack key={i} size="small" />
        ))}
      </div>
      {player.melds.length > 0 && (
        <div className="meld-area meld-small">
          {player.melds.map((meld: any, i: number) => (
            <div key={i} className="meld-group-small">
              {meld.tiles.map((code: TileCode, j: number) => (
                <TileDisplay key={j} code={code} disabled size="small" />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ===== 侧面玩家（左右，竖排） =====
export function OpponentSide({ player, isCurrent, side, isDealer, aiTag }: {
  player: OpponentPlayerInfo;
  isCurrent: boolean;
  side: 'left' | 'right';
  isDealer: boolean;
  aiTag?: React.ReactNode;
}) {
  if (!player) return null;
  const icon = player.gender === 'female' ? '👩' : '👨';

  const handSection = (
    <div className={`side-hand-row side-hand-${side}`}>
      {Array.from({ length: Math.min(player.handSize, 13) }).map((_, i) => (
        <TileBack key={i} size="small" />
      ))}
    </div>
  );

  const meldsSection = player.melds.length > 0 ? (
    <div className={`side-melds side-melds-${side}`}>
      {player.melds.map((meld: any, i: number) => (
        <div key={i} className={`side-meld-group side-meld-${side}`}>
          {meld.tiles.map((code: TileCode, j: number) => (
            <TileDisplay key={j} code={code} disabled size="small" />
          ))}
        </div>
      ))}
    </div>
  ) : null;

  return (
    <div className={`opponent-side ${side} ${isCurrent ? 'is-current' : ''} ${player.isHu ? 'is-hu' : ''}`}>
      <div className="opponent-header">
        <span className="opponent-name">{icon} {player.name}</span>
        {aiTag}
        {isDealer && <span className="dealer-badge-small">庄</span>}
        <span className="opponent-score">💰{player.score}</span>
        {player.isHu && <span className="hu-badge-small">胡</span>}
        {isCurrent && <span className="turn-indicator">◀</span>}
      </div>
      <div className={`side-body side-body-${side}`}>
        {side === 'left' ? (
          <>{handSection}{meldsSection}</>
        ) : (
          <>{meldsSection}{handSection}</>
        )}
      </div>
    </div>
  );
}
