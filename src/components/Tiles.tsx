/**
 * 牌面渲染组件 — TileDisplay（正面）、TileBack（背面）
 */
import React from 'react';
import { TileCode, Suit, codeToSuitValue, tileName } from '../core/types';

// ===== GitHub 麻将素材 =====
const TILE_BASE_URL = 'https://raw.githubusercontent.com/FluffyStuff/riichi-mahjong-tiles/master/Export/Regular';

/** 将 TileCode 转为素材文件名 */
export function getTileImageUrl(code: TileCode): string {
  const { suit, value } = codeToSuitValue(code);
  const prefix = suit === Suit.Tiao ? 'Sou' : 'Pin';
  return `${TILE_BASE_URL}/${prefix}${value}.png`;
}

export const TILE_BACK_URL = `${TILE_BASE_URL}/Back.png`;

/** 牌面渲染组件 — 带立体边框 */
export function TileDisplay({ code, onClick, selected, disabled, dimmed, glowing, size = 'normal' }: {
  code: TileCode;
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  dimmed?: boolean;
  glowing?: boolean;
  size?: 'normal' | 'medium' | 'small';
}) {
  const cls = [
    'tile',
    `tile-${size}`,
    selected ? 'tile-selected' : '',
    dimmed ? 'tile-dimmed' : '',
    disabled ? 'tile-disabled' : '',
    glowing ? 'tile-glowing' : '',
  ].filter(Boolean).join(' ');

  return (
    <button
      className={cls}
      onClick={onClick}
      disabled={disabled}
      title={tileName(code)}
    >
      <img src={getTileImageUrl(code)} alt={tileName(code)} draggable={false} />
    </button>
  );
}

/** 牌背 */
export function TileBack({ size = 'small' }: { size?: 'small' | 'medium' }) {
  return (
    <span className={`tile tile-back tile-${size}`}>
      <img src={TILE_BACK_URL} alt="牌背" draggable={false} />
    </span>
  );
}
