import React, { useState, useEffect, useRef } from 'react';
import { useGame } from './hooks/useGame';
import { GamePhase, Suit, ActionType, TileCode, tileName, FanType, MeldType } from './core/types';
import { Gender } from './core/NamePool';
import { getMuted, setMuted } from './core/VoiceSystem';

// 提取的子组件
import { TileDisplay, TileBack } from './components/Tiles';
import { DiceAnimation } from './components/DiceAnimation';
import { HuBanner, FAN_NAMES } from './components/HuBanner';
import { WallDisplay, DealingAnimation } from './components/DealingAnimation';
import { OpponentTop, OpponentSide } from './components/Opponents';

import './App.css';

/** 操作按钮配置 */
const ACTION_CONFIG: Record<string, { icon: string; label: string; className: string }> = {
  [ActionType.Hu]: { icon: '🏆', label: '胡', className: 'btn-action-hu' },
  [ActionType.Gang]: { icon: '💥', label: '杠', className: 'btn-action-gang' },
  [ActionType.Peng]: { icon: '🔥', label: '碰', className: 'btn-action-peng' },
  [ActionType.Pass]: { icon: '👋', label: '过', className: 'btn-action-pass' },
};

// AI 个性标签配置（调试面板用）
const AI_PERSONALITY_LABEL: Record<string, { icon: string; label: string; color: string }> = {
  aggressive: { icon: '🔥', label: '激进', color: '#e74c3c' },
  conservative: { icon: '🛡️', label: '保守', color: '#3498db' },
  balanced: { icon: '⚖️', label: '均衡', color: '#2ecc71' },
};

export default function App() {
  const { state, startGame, discard, doAction, dismissHuAnnouncement, confirmDice, debugParams, buildReplayUrl } = useGame();
  const [diceAnimDone, setDiceAnimDone] = useState(false);
  const [muted, setMutedState] = useState(getMuted());
  const boardRef = useRef<HTMLDivElement>(null);

  // 动态缩放：根据窗口宽度缩放 game-board
  useEffect(() => {
    const DESIGN_WIDTH = 1300;
    const updateScale = () => {
      const el = boardRef.current;
      if (!el) return;
      const vw = window.innerWidth;
      const scale = Math.min(1, vw / DESIGN_WIDTH);
      el.style.transform = `scale(${scale})`;
      el.style.height = `${100 / scale}vh`;
    };
    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, [state.phase]);

  const toggleMute = () => {
    const newMuted = !muted;
    setMutedState(newMuted);
    setMuted(newMuted);
  };

  const genderIcon = (g: Gender) => g === 'female' ? '👩' : '👨';

  /** 获取指定 AI 玩家的个性标签（仅调试模式展示） */
  const getAITag = (playerIndex: number) => {
    if (!state.debugMode) return null;
    const ai = state.aiPersonalities.find(a => a.playerIndex === playerIndex);
    if (!ai) return null;
    const cfg = AI_PERSONALITY_LABEL[ai.type];
    if (!cfg) return null;
    return <span className="ai-personality-tag" style={{ color: cfg.color }} title={`AI 个性: ${cfg.label}`}>{cfg.icon}{cfg.label}</span>;
  };

  // ===== 初始界面 =====
  if (state.phase === GamePhase.Init) {
    return (
      <div className="game-container">
        <div className="start-screen">
          <h1>🀄 四川麻将</h1>
          <h2>血战到底</h2>
          <p className="subtitle">单机版 · 一人 vs 三AI · 条筒两门</p>
          <p className="subtitle voice-hint">🔊 语音播报</p>
          <StartButton onClick={() => { setDiceAnimDone(false); startGame(); }} label="🀄 开始游戏" />
        </div>
      </div>
    );
  }

  // ===== 骰子动画阶段 =====
  if (state.phase === GamePhase.Rolling && state.diceResult && !diceAnimDone) {
    return (
      <div className="game-container">
        <DiceAnimation
          diceResult={state.diceResult}
          onConfirm={() => {
            setDiceAnimDone(true);
            confirmDice();
          }}
        />
      </div>
    );
  }

  // ===== 发牌动画阶段 =====
  if (state.phase === GamePhase.Rolling || state.phase === GamePhase.Dealing) {
    return (
      <div className="game-container">
        <DealingAnimation
          progress={state.dealingProgress}
          dealerIndex={state.dealerIndex}
          playerNames={state.players.map(p => ({ name: p.name, gender: p.gender }))}
        />
        {state.wallSegments.length > 0 && (
          <WallDisplay wallSegments={state.wallSegments} dealerIndex={state.dealerIndex} />
        )}
      </div>
    );
  }

  // ===== 游戏主界面 =====
  const humanPlayer = state.players[0];
  const topPlayer = state.players[2];
  const leftPlayer = state.players[3];
  const rightPlayer = state.players[1];

  return (
    <div className="game-container">
      <div className="game-board" ref={boardRef}>
        {/* 顶部：对面玩家(2号) */}
        <div className="player-area player-top">
          <OpponentTop player={topPlayer} isCurrent={state.currentPlayer === 2} isDealer={state.dealerIndex === 2} aiTag={getAITag(2)} />
        </div>

        {/* 中间行 */}
        <div className="middle-row">
          <div className="player-area player-left">
            <OpponentSide player={leftPlayer} isCurrent={state.currentPlayer === 3} side="left" isDealer={state.dealerIndex === 3} aiTag={getAITag(3)} />
          </div>

          {/* 中间：信息区 + 出牌池 */}
          <div className="center-area">
            <GameInfoBar state={state} buildReplayUrl={buildReplayUrl} />
            <DiscardPool players={state.players} />
          </div>

          <div className="player-area player-right">
            <OpponentSide player={rightPlayer} isCurrent={state.currentPlayer === 1} side="right" isDealer={state.dealerIndex === 1} aiTag={getAITag(1)} />
          </div>
        </div>

        {/* 底部：真人玩家(0号) */}
        <div className="player-area player-bottom">
          <div className="human-info-bar">
            <span className="player-label">{genderIcon(humanPlayer?.gender ?? 'male')} {humanPlayer?.name ?? '本'}</span>
            {state.dealerIndex === 0 && <span className="dealer-badge">🎯庄</span>}
            <span className="score">💰 {humanPlayer?.score ?? 0}</span>
            {humanPlayer?.isHu && <span className="hu-badge">🏆 已胡</span>}
            <button className="btn-mute" onClick={toggleMute} title={muted ? '取消静音' : '静音'}>
              {muted ? '🔇' : '🔊'}
            </button>
          </div>

          {/* 副露区 */}
          {humanPlayer?.melds.length > 0 && (
            <div className="meld-area">
              {humanPlayer.melds.map((meld, i) => (
                <div key={i} className="meld-group">
                  {meld.tiles.map((code, j) => (
                    <TileDisplay key={j} code={code} disabled size="medium" />
                  ))}
                </div>
              ))}
            </div>
          )}

          {/* 手牌 */}
          <HumanHandArea
            humanHand={state.humanHand}
            justDrawnTile={state.justDrawnTile}
            canDiscard={state.canDiscard}
            onDiscard={discard}
          />

          {/* 操作按钮 */}
          {state.waitingForHuman && (
            <div className="action-bar">
              {state.pendingActions.map((action, i) => {
                const config = ACTION_CONFIG[action.type] || { icon: '❓', label: action.type, className: 'btn-action-pass' };
                return (
                  <button
                    key={i}
                    className={`btn-action ${config.className}`}
                    onClick={() => doAction(action.type, action.tiles?.[0], action.gangType)}
                  >
                    <span className="btn-action-icon">{config.icon}</span>
                    <span className="btn-action-label">{config.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 聊天气泡 */}
      {state.chatBubbles.map((bubble, i) => {
        const player = state.players[bubble.playerIndex];
        const posClass =
          bubble.playerIndex === 0 ? 'bubble-bottom' :
          bubble.playerIndex === 1 ? 'bubble-right' :
          bubble.playerIndex === 2 ? 'bubble-top' :
          'bubble-left';
        return (
          <div key={`${bubble.timestamp}-${i}`} className={`chat-bubble ${posClass}`}>
            <span className="bubble-name">{player?.name ?? '???'}</span>
            <span className="bubble-text">{bubble.text}</span>
          </div>
        );
      })}

      {/* 调试面板 */}
      {state.debugMode && state.phase !== GamePhase.Init && (
        <DebugPanel state={state} debugParams={debugParams} buildReplayUrl={buildReplayUrl} />
      )}

      {/* 胡牌大展示 */}
      {state.huAnnouncement && (
        <HuBanner announcement={state.huAnnouncement} onDismiss={dismissHuAnnouncement} />
      )}

      {/* 游戏结束面板 */}
      {state.phase === GamePhase.GameOver && !state.huAnnouncement && (
        <GameOverPanel
          state={state}
          onRestart={() => { setDiceAnimDone(false); startGame(); }}
        />
      )}
    </div>
  );
}

// ===== 内部子组件 =====

/** 浮夸开始按钮（复用于开始 + 下一局） */
function StartButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <div className="btn-start-wrap" onClick={onClick}>
      <span className="btn-start-particle" />
      <span className="btn-start-particle" />
      <span className="btn-start-particle" />
      <span className="btn-start-particle" />
      <span className="btn-start-star">✦</span>
      <span className="btn-start-star">✧</span>
      <span className="btn-start-star">✦</span>
      <span className="btn-start-star">✧</span>
      <span className="btn-start-ring" />
      <span className="btn-start-ring" />
      <span className="btn-start-shadow" />
      <button className="btn-start">{label}</button>
    </div>
  );
}

/** 游戏信息栏 */
function GameInfoBar({ state, buildReplayUrl }: { state: any; buildReplayUrl: (seed: number, debug?: boolean) => string }) {
  return (
    <div className="game-info">
      <span className={`wall-count-big ${state.wallCount <= 5 ? 'wall-danger' : ''}`}>
        🀫 牌山 <span className="wall-number">{state.wallCount}</span>
        {state.wallCount <= 5 && state.wallCount > 0 && <span className="wall-warning">⚠ 即将流局!</span>}
      </span>
      {state.diceResult && (
        <span className="dice-badge">
          🎲 {state.diceResult.die1}+{state.diceResult.die2}={state.diceResult.total}
        </span>
      )}
      <span className="phase-badge">
        {state.phase === GamePhase.Playing ? '🎮 进行中' :
         state.phase === GamePhase.GameOver ? '🏁 已结束' : '⏳'}
      </span>
      {state.seed > 0 && state.debugMode && (
        <span className="seed-badge" title={`种子: ${state.seed}\n点击复制回放链接`}
          onClick={() => {
            const url = buildReplayUrl(state.seed, true);
            navigator.clipboard?.writeText(url);
          }}>
          🌱 {state.seed}
        </span>
      )}
    </div>
  );
}

/** 出牌池 */
function DiscardPool({ players }: { players: any[] }) {
  return (
    <div className="discard-pool">
      <div className="pool-row pool-top">
        {players[2]?.discards.map((code: TileCode, i: number) => (
          <TileDisplay key={`d2-${i}`} code={code} disabled size="small" />
        ))}
      </div>
      <div className="pool-middle-row">
        <div className="pool-col pool-left-col">
          {players[3]?.discards.map((code: TileCode, i: number) => (
            <TileDisplay key={`d3-${i}`} code={code} disabled size="small" />
          ))}
        </div>
        <div className="pool-col pool-right-col">
          {players[1]?.discards.map((code: TileCode, i: number) => (
            <TileDisplay key={`d1-${i}`} code={code} disabled size="small" />
          ))}
        </div>
      </div>
      <div className="pool-row pool-bottom">
        {players[0]?.discards.map((code: TileCode, i: number) => (
          <TileDisplay key={`d0-${i}`} code={code} disabled size="small" />
        ))}
      </div>
    </div>
  );
}

/** 真人手牌区 */
function HumanHandArea({ humanHand, justDrawnTile, canDiscard, onDiscard }: {
  humanHand: TileCode[];
  justDrawnTile: TileCode | null;
  canDiscard: boolean;
  onDiscard: (tile: TileCode) => void;
}) {
  const drawn = justDrawnTile;
  let normalTiles = [...humanHand];
  let drawnTile: TileCode | null = null;
  if (drawn !== null) {
    const lastIdx = normalTiles.lastIndexOf(drawn);
    if (lastIdx !== -1) {
      drawnTile = normalTiles.splice(lastIdx, 1)[0];
    }
  }
  return (
    <div className="hand-area">
      {normalTiles.map((code, i) => (
        <TileDisplay
          key={`hand-${code}-${i}`}
          code={code}
          disabled={!canDiscard}
          onClick={() => canDiscard && onDiscard(code)}
        />
      ))}
      {drawnTile !== null && (
        <>
          <div className="hand-drawn-gap" />
          <TileDisplay
            key={`drawn-${drawnTile}`}
            code={drawnTile}
            disabled={!canDiscard}
            onClick={() => canDiscard && onDiscard(drawnTile!)}
            glowing
          />
        </>
      )}
    </div>
  );
}

/** 调试面板 */
function DebugPanel({ state, debugParams, buildReplayUrl }: { state: any; debugParams: any; buildReplayUrl: (seed: number, debug?: boolean) => string }) {
  return (
    <div className="debug-panel">
      <div className="debug-title">🔧 Debug</div>
      {state.seed > 0 && (
        <div className="debug-row">
          <span className="debug-label">Seed:</span>
          <span className="debug-value">{state.seed}</span>
          <button className="debug-copy-btn" onClick={() => {
            const url = buildReplayUrl(state.seed, true);
            navigator.clipboard?.writeText(url);
          }} title="复制回放链接">📋</button>
        </div>
      )}
      {state.aiPersonalities.length > 0 && (
        <div className="debug-row">
          <span className="debug-label">AI:</span>
          <span className="debug-value">
            {state.aiPersonalities.map((a: any) => {
              const cfg = AI_PERSONALITY_LABEL[a.type];
              return cfg ? `P${a.playerIndex}${cfg.icon}${cfg.label}` : `P${a.playerIndex}:${a.type}`;
            }).join(' ')}
          </span>
        </div>
      )}
      {debugParams.aiDelay !== null && (
        <div className="debug-row">
          <span className="debug-label">Delay:</span>
          <span className="debug-value">{debugParams.aiDelay}ms</span>
        </div>
      )}
    </div>
  );
}

/** 游戏结束面板 */
function GameOverPanel({ state, onRestart }: { state: any; onRestart: () => void }) {
  const genderIcon = (g: Gender) => g === 'female' ? '👩' : '👨';
  const BASE_POINT = 5;

  return (
    <div className="game-over-overlay">
      <div className="game-over-card">
        <h2>{state.isLiuJu ? '🀫 流局 · 查叫结算' : '🏁 本局结束'}</h2>

        {/* 流局查叫详情 */}
        {state.isLiuJu && state.chaJiaoResults.length > 0 && (
          <div className="cha-jiao-section">
            <div className="cha-jiao-title">📋 查叫结果</div>
            {state.chaJiaoResults.map((r: any, i: number) => {
              const p = state.players[r.playerIndex];
              if (!p) return null;
              return (
                <div key={i} className={`cha-jiao-row ${r.isTing ? 'cha-jiao-ting' : 'cha-jiao-no-ting'} ${r.playerIndex === 0 ? 'is-human' : ''}`}>
                  <div className="cha-jiao-player">
                    <span className="cha-jiao-name">{genderIcon(p.gender)} {p.name}</span>
                    {r.isHuaZhu ? (
                      <span className="cha-jiao-status cha-status-huazhu">🐷 花猪</span>
                    ) : r.isTing ? (
                      <span className="cha-jiao-status cha-status-ting">✅ 有叫</span>
                    ) : (
                      <span className="cha-jiao-status cha-status-no-ting">❌ 无叫</span>
                    )}
                  </div>
                  {r.isTing && r.waitTiles && r.waitTiles.length > 0 && (
                    <div className="cha-jiao-wait">
                      <span className="cha-jiao-wait-label">听：</span>
                      <div className="cha-jiao-wait-tiles">
                        {r.waitTiles.map((code: TileCode, j: number) => (
                          <TileDisplay key={j} code={code} disabled size="small" />
                        ))}
                      </div>
                    </div>
                  )}
                  {!r.isTing && r.penalty > 0 && (
                    <div className="cha-jiao-penalty">
                      <span className="score-negative">赔付 -{r.penalty}</span>
                    </div>
                  )}
                  {r.isTing && r.penalty === 0 && (
                    <div className="cha-jiao-income">
                      {(() => {
                        const sc = state.players[r.playerIndex]?.roundScore ?? 0;
                        return sc > 0 ? <span className="score-positive">+{sc}</span> : null;
                      })()}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* 胡牌计分明细 */}
        {state.huResults.length > 0 && (
          <div className="hu-detail-section">
            <div className="hu-detail-title">🀄 胡牌明细</div>
            {state.huResults.map((hr: any, i: number) => {
              const huPlayer = state.players[hr.playerIndex];
              if (!huPlayer) return null;
              const fanNames = hr.fans.map((f: FanType) => FAN_NAMES[f] || f);
              return (
                <div key={i} className={`hu-detail-row ${hr.playerIndex === 0 ? 'is-human' : ''}`}>
                  <div className="hu-detail-header">
                    <span className="hu-detail-name">{genderIcon(huPlayer.gender)} {huPlayer.name}</span>
                    <span className="hu-detail-type">{hr.isSelfDraw ? '🀄 自摸' : '🏆 点炮胡'}</span>
                  </div>
                  {hr.winTile !== undefined && (
                    <div className="hu-detail-tile-row">
                      <span className="hu-detail-label">胡牌：</span>
                      <TileDisplay code={hr.winTile} disabled size="small" />
                      <span className="hu-detail-tile-name">{tileName(hr.winTile)}</span>
                    </div>
                  )}
                  <div className="hu-detail-fans">
                    <span className="hu-detail-label">番型：</span>
                    <div className="hu-detail-fan-tags">
                      {fanNames.map((name: string, j: number) => (
                        <span key={j} className="hu-detail-fan-tag">{name}</span>
                      ))}
                    </div>
                  </div>
                  <div className="hu-detail-calc">
                    <span className="hu-detail-label">计算：</span>
                    <span className="hu-detail-formula">
                      {hr.totalFan}番 × {BASE_POINT}底分 = {hr.totalFan * BASE_POINT}分
                      {hr.isSelfDraw ? ` × ${state.players.filter((p: any) => p.index !== hr.playerIndex).filter((p: any) => {
                        const huBefore = state.huResults.filter((_: any, idx: number) => idx < i).map((h: any) => h.playerIndex);
                        return !huBefore.includes(p.index);
                      }).length}家` : ''}
                    </span>
                  </div>
                  <div className="hu-detail-pay">
                    {hr.isSelfDraw ? (
                      <span className="hu-detail-pay-info">
                        其余未胡玩家每人付 <span className="score-negative">-{hr.totalFan * BASE_POINT}</span>
                        ，共收 <span className="score-positive">+{hr.totalScore}</span>
                      </span>
                    ) : (
                      <span className="hu-detail-pay-info">
                        {state.players[hr.fromPlayer!]?.name ?? '?'} 点炮，付 <span className="score-negative">-{hr.totalScore}</span>
                        ，{huPlayer.name} 收 <span className="score-positive">+{hr.totalScore}</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* 杠结算明细 */}
        {state.gangSettlements && state.gangSettlements.length > 0 && (
          <div className="gang-settle-list">
            <div className="gang-settle-title">💨 刮风下雨明细</div>
            {state.gangSettlements.map((gs: any, i: number) => {
              const gangPlayerName = state.players[gs.player]?.name ?? `P${gs.player}`;
              const isAnGang = gs.type === 'an_gang';
              const isBuGang = gs.type === 'bu_gang';
              const label = isAnGang ? '🌧 下雨(暗杠)' : '🌬 刮风(' + (isBuGang ? '补杠' : '直杠') + ')';
              const fromName = gs.from !== undefined ? (state.players[gs.from]?.name ?? `P${gs.from}`) : '';
              return (
                <div key={i} className="gang-settle-row">
                  <span className="gang-settle-label">{label}</span>
                  <span>{gangPlayerName}</span>
                  <span className="score-positive">+{gs.score}{isAnGang || isBuGang ? '×每家' : ''}</span>
                  {gs.from !== undefined && !isAnGang && !isBuGang && <span style={{color:'#e74c3c'}}>← {fromName}</span>}
                </div>
              );
            })}
          </div>
        )}

        {/* 最终得分汇总 */}
        <div className="final-scores">
          <div className="final-scores-title">📊 本局得分</div>
          {state.players.map((p: any) => (
            <div key={p.index} className={`score-row ${p.index === 0 ? 'is-human' : ''}`}>
              <span>{genderIcon(p.gender)} {p.name}</span>
              <span className={p.roundScore >= 0 ? 'score-positive' : 'score-negative'}>
                {p.roundScore >= 0 ? '+' : ''}{p.roundScore}
              </span>
              <span style={{ fontWeight: 'bold', marginLeft: 8 }}>💰{p.score}</span>
              {p.isHu && <span className="hu-tag">胡</span>}
            </div>
          ))}
        </div>
        <StartButton onClick={onRestart} label="🀄 开启下一局" />
      </div>
    </div>
  );
}
