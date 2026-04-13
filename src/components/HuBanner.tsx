/**
 * 胡牌全屏公告组件
 */
import React from 'react';
import { TileCode, FanType, tileName } from '../core/types';
import { HuAnnouncement } from '../hooks/useGame';
import { getTileImageUrl } from './Tiles';

// ===== 番型中文名称 =====
export const FAN_NAMES: Record<string, string> = {
  [FanType.PingHu]: '平胡',
  [FanType.PengPengHu]: '碰碰胡',
  [FanType.QingYiSe]: '清一色',
  [FanType.QiDui]: '七对',
  [FanType.JinGouDiao]: '金钩钓',
  [FanType.DaiYaoJiu]: '带幺九',
  [FanType.QingQiDui]: '清七对',
  [FanType.LongQiDui]: '龙七对',
  [FanType.QingDui]: '清碰碰胡',
  [FanType.JiangDui]: '将对',
  [FanType.MenQing]: '门清',
  [FanType.TianHu]: '天胡',
  [FanType.DiHu]: '地胡',
};

export function HuBanner({ announcement, onDismiss }: {
  announcement: HuAnnouncement;
  onDismiss: () => void;
}) {
  const icon = announcement.gender === 'female' ? '👩' : '👨';
  const huTypeText = announcement.isSelfDraw ? '自摸' : '胡牌';
  const fanNames = announcement.fans.map(f => FAN_NAMES[f] || f);
  const winTileUrl = getTileImageUrl(announcement.winTile);

  return (
    <div className="hu-announce-overlay" onClick={onDismiss}>
      <div className="hu-announce-container">
        <div className="hu-announce-glow" />
        <div className="hu-announce-title">
          {announcement.isSelfDraw ? '🀄 自摸！' : '🏆 胡了！'}
        </div>
        <div className="hu-announce-player">
          <span className="hu-announce-icon">{icon}</span>
          <span className="hu-announce-name">{announcement.playerName}</span>
          <span className="hu-announce-type">{huTypeText}</span>
        </div>
        <div className="hu-announce-tile-wrap">
          <div className="hu-announce-tile-label">胡牌</div>
          <div className="hu-announce-tile">
            <img src={winTileUrl} alt={tileName(announcement.winTile)} draggable={false} />
          </div>
          <div className="hu-announce-tile-name">{tileName(announcement.winTile)}</div>
        </div>
        {fanNames.length > 0 && (
          <div className="hu-announce-fans">
            {fanNames.map((name, i) => (
              <span key={i} className="hu-announce-fan-tag">{name}</span>
            ))}
          </div>
        )}
        <div className="hu-announce-score">
          <span className="hu-announce-fan-num">{announcement.totalFan}</span>
          <span className="hu-announce-fan-label">番</span>
        </div>
        {!announcement.isSelfDraw && announcement.fromPlayerName && (
          <div className="hu-announce-from">
            点炮：{announcement.fromPlayerName}
          </div>
        )}
        <div className="hu-announce-hint">点击任意处继续</div>
      </div>
    </div>
  );
}
