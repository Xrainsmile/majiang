import React, { useState, useEffect, useRef } from 'react';
import { useGame, ChatBubble } from './hooks/useGame';
import { GamePhase, Suit, ActionType, TileCode, codeToSuit, codeToSuitValue, tileName, MeldType, DiceResult, WallSegment } from './core/types';
import { Gender } from './core/NamePool';
import { getMuted, setMuted } from './core/VoiceSystem';
import './App.css';

// ===== GitHub 麻将素材 =====
const TILE_BASE_URL = 'https://raw.githubusercontent.com/FluffyStuff/riichi-mahjong-tiles/master/Export/Regular';

/** 将 TileCode 转为素材文件名 */
function getTileImageUrl(code: TileCode): string {
  const { suit, value } = codeToSuitValue(code);
  const prefix = suit === Suit.Tiao ? 'Sou' : 'Pin';
  return `${TILE_BASE_URL}/${prefix}${value}.png`;
}

const TILE_BACK_URL = `${TILE_BASE_URL}/Back.png`;

/** 牌面渲染组件 — 带立体边框 */
function TileDisplay({ code, onClick, selected, disabled, dimmed, size = 'normal' }: {
  code: TileCode;
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  dimmed?: boolean;
  size?: 'normal' | 'medium' | 'small';
}) {
  const cls = [
    'tile',
    `tile-${size}`,
    selected ? 'tile-selected' : '',
    dimmed ? 'tile-dimmed' : '',
    disabled ? 'tile-disabled' : '',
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
function TileBack({ size = 'small' }: { size?: 'small' | 'medium' }) {
  return (
    <span className={`tile tile-back tile-${size}`}>
      <img src={TILE_BACK_URL} alt="牌背" draggable={false} />
    </span>
  );
}

/** 操作按钮配置 */
const ACTION_CONFIG: Record<string, { icon: string; label: string; className: string }> = {
  [ActionType.Hu]: { icon: '🏆', label: '胡', className: 'btn-action-hu' },
  [ActionType.Gang]: { icon: '💥', label: '杠', className: 'btn-action-gang' },
  [ActionType.Peng]: { icon: '🔥', label: '碰', className: 'btn-action-peng' },
  [ActionType.Pass]: { icon: '👋', label: '过', className: 'btn-action-pass' },
};

// ===== 3D骰子面：用圆点绘制 =====
function DiceFace3D({ value }: { value: number }) {
  // 标准骰子点位布局
  const dotPositions: Record<number, [number, number][]> = {
    1: [[50, 50]],
    2: [[25, 25], [75, 75]],
    3: [[25, 25], [50, 50], [75, 75]],
    4: [[25, 25], [75, 25], [25, 75], [75, 75]],
    5: [[25, 25], [75, 25], [50, 50], [25, 75], [75, 75]],
    6: [[25, 25], [75, 25], [25, 50], [75, 50], [25, 75], [75, 75]],
  };
  const dots = dotPositions[value] || [];
  return (
    <>
      {dots.map(([x, y], i) => (
        <span key={i} className="dice3d-dot" style={{ left: `${x}%`, top: `${y}%` }} />
      ))}
    </>
  );
}

// ===== 3D骰子单体 =====
function Dice3DCube({ targetValue, rolling, delay }: {
  targetValue: number;
  rolling: boolean;
  delay: number;
}) {
  // 每个点数对应的旋转角度（让该面朝上）
  const faceRotation: Record<number, string> = {
    1: 'rotateX(0deg) rotateY(0deg)',        // 正面朝上
    2: 'rotateX(0deg) rotateY(-90deg)',      // 右面朝上
    3: 'rotateX(90deg) rotateY(0deg)',       // 顶面朝上
    4: 'rotateX(-90deg) rotateY(0deg)',      // 底面朝上
    5: 'rotateX(0deg) rotateY(90deg)',       // 左面朝上
    6: 'rotateX(180deg) rotateY(0deg)',      // 背面朝上
  };

  const finalTransform = rolling ? '' : faceRotation[targetValue];

  return (
    <div className="dice3d-scene" style={{ animationDelay: `${delay}s` }}>
      <div
        className={`dice3d-cube ${rolling ? 'dice3d-rolling' : 'dice3d-stopped'}`}
        style={!rolling ? { transform: finalTransform } : undefined}
      >
        {/* 6个面: 1-front, 2-right, 3-top, 4-bottom, 5-left, 6-back */}
        <div className="dice3d-face dice3d-face-1"><DiceFace3D value={1} /></div>
        <div className="dice3d-face dice3d-face-2"><DiceFace3D value={2} /></div>
        <div className="dice3d-face dice3d-face-3"><DiceFace3D value={3} /></div>
        <div className="dice3d-face dice3d-face-4"><DiceFace3D value={4} /></div>
        <div className="dice3d-face dice3d-face-5"><DiceFace3D value={5} /></div>
        <div className="dice3d-face dice3d-face-6"><DiceFace3D value={6} /></div>
      </div>
      {/* 地面阴影 */}
      <div className={`dice3d-shadow ${rolling ? 'dice3d-shadow-rolling' : 'dice3d-shadow-stopped'}`} />
    </div>
  );
}

// ===== 骰子动画组件 =====
function DiceAnimation({ diceResult, onComplete }: {
  diceResult: DiceResult;
  onComplete: () => void;
}) {
  const [rolling, setRolling] = useState(true);
  const [showResult, setShowResult] = useState(false);

  useEffect(() => {
    // 滚动1.8秒后停止
    const rollTimer = setTimeout(() => {
      setRolling(false);
      // 停止后0.6秒显示结果
      setTimeout(() => {
        setShowResult(true);
        // 再过1.0秒完成
        setTimeout(onComplete, 1000);
      }, 600);
    }, 1800);

    return () => clearTimeout(rollTimer);
  }, [diceResult, onComplete]);

  const sideNames = ['庄家(你)', '下家', '对家', '上家'];

  return (
    <div className="dice-overlay">
      <div className="dice3d-title">🎲 掷骰子</div>
      <div className="dice3d-container">
        <Dice3DCube targetValue={diceResult.die1} rolling={rolling} delay={0} />
        <Dice3DCube targetValue={diceResult.die2} rolling={rolling} delay={0.08} />
      </div>
      {showResult && (
        <div className="dice-result-info">
          <div className="dice-sum">
            {diceResult.die1} + {diceResult.die2} = <span className="dice-total">{diceResult.total}</span>
          </div>
          <div className="dice-detail">
            {sideNames[diceResult.drawSide]}方位摸牌 · 留{diceResult.startStack}墩
          </div>
        </div>
      )}
    </div>
  );
}

// ===== 牌山展示组件 =====
function WallDisplay({ wallSegments, dealerIndex }: {
  wallSegments: WallSegment[];
  dealerIndex: number;
}) {
  if (!wallSegments || wallSegments.length === 0) return null;

  // 四面牌山: 0=下方(庄家), 1=右方, 2=上方, 3=左方
  // 根据庄家位置调整显示
  const sideLabels = ['下', '右', '上', '左'];

  return (
    <div className="wall-display">
      {/* 上方牌山 */}
      <div className="wall-side wall-top-row">
        {wallSegments[2]?.stacks.map((_, i) => (
          <div key={i} className="wall-stack">
            <div className="wall-tile-mini" />
            <div className="wall-tile-mini wall-tile-bottom" />
          </div>
        ))}
      </div>

      <div className="wall-middle-row">
        {/* 左方牌山 */}
        <div className="wall-side wall-left-col">
          {wallSegments[3]?.stacks.map((_, i) => (
            <div key={i} className="wall-stack-v">
              <div className="wall-tile-mini" />
              <div className="wall-tile-mini wall-tile-bottom" />
            </div>
          ))}
        </div>

        {/* 中间空白 */}
        <div className="wall-center-space" />

        {/* 右方牌山 */}
        <div className="wall-side wall-right-col">
          {wallSegments[1]?.stacks.map((_, i) => (
            <div key={i} className="wall-stack-v">
              <div className="wall-tile-mini" />
              <div className="wall-tile-mini wall-tile-bottom" />
            </div>
          ))}
        </div>
      </div>

      {/* 下方牌山 */}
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

// ===== 发牌动画组件 =====
function DealingAnimation({ progress, dealerIndex, playerNames }: {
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

export default function App() {
  const { state, startGame, discard, doAction } = useGame();
  const [diceAnimDone, setDiceAnimDone] = useState(false);
  const [muted, setMutedState] = useState(getMuted());

  const toggleMute = () => {
    const newMuted = !muted;
    setMutedState(newMuted);
    setMuted(newMuted);
  };

  // 获取性别图标
  const genderIcon = (g: Gender) => g === 'female' ? '👩' : '👨';

  // ===== 初始界面 =====
  if (state.phase === GamePhase.Init) {
    return (
      <div className="game-container">
        <div className="start-screen">
          <h1>🀄 四川麻将</h1>
          <h2>血战到底</h2>
          <p className="subtitle">单机版 · 一人 vs 三AI · 条筒两门</p>
          <p className="subtitle voice-hint">🔊 语音播报</p>
          <div className="btn-start-wrap" onClick={() => {
            setDiceAnimDone(false);
            startGame();
          }}>
            {/* 粒子装饰 */}
            <span className="btn-start-particle" />
            <span className="btn-start-particle" />
            <span className="btn-start-particle" />
            <span className="btn-start-particle" />
            {/* 星星装饰 */}
            <span className="btn-start-star">✦</span>
            <span className="btn-start-star">✧</span>
            <span className="btn-start-star">✦</span>
            <span className="btn-start-star">✧</span>
            {/* 脉冲光环 */}
            <span className="btn-start-ring" />
            <span className="btn-start-ring" />
            {/* 阴影层 */}
            <span className="btn-start-shadow" />
            {/* 主按钮 */}
            <button className="btn-start">
              🀄 开始游戏
            </button>
          </div>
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
          onComplete={() => setDiceAnimDone(true)}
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
      <div className="game-board">
        {/* 顶部：对面玩家(2号) */}
        <div className="player-area player-top">
          <OpponentTop player={topPlayer} isCurrent={state.currentPlayer === 2} isDealer={state.dealerIndex === 2} />
        </div>

        {/* 中间行 */}
        <div className="middle-row">
          {/* 左侧：左手玩家(3号) */}
          <div className="player-area player-left">
            <OpponentSide player={leftPlayer} isCurrent={state.currentPlayer === 3} side="left" isDealer={state.dealerIndex === 3} />
          </div>

          {/* 中间：牌池&信息 */}
          <div className="center-area">
            <div className="game-info">
              <span className="wall-count">🀫 牌山: {state.wallCount}</span>
              {state.diceResult && (
                <span className="dice-badge">
                  🎲 {state.diceResult.die1}+{state.diceResult.die2}={state.diceResult.total}
                </span>
              )}
              <span className="phase-badge">
                {state.phase === GamePhase.Playing ? '🎮 进行中' :
                 state.phase === GamePhase.GameOver ? '🏁 已结束' : '⏳'}
              </span>
            </div>
            <div className="discard-pool">
              {state.players.flatMap((p, pi) =>
                p.discards.slice(-6).map((code, i) => (
                  <TileDisplay key={`pool-${pi}-${i}`} code={code} disabled size="small" />
                ))
              )}
            </div>
          </div>

          {/* 右侧：右手玩家(1号) */}
          <div className="player-area player-right">
            <OpponentSide player={rightPlayer} isCurrent={state.currentPlayer === 1} side="right" isDealer={state.dealerIndex === 1} />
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
          <div className="hand-area">
            {state.humanHand.map((code, i) => (
              <TileDisplay
                key={`hand-${code}-${i}`}
                code={code}
                disabled={!state.canDiscard}
                onClick={() => state.canDiscard && discard(code)}
              />
            ))}
          </div>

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
        // 根据玩家位置确定气泡位置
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

      {/* 事件日志 */}
      <div className="event-log">
        {state.eventLog.map((msg, i) => (
          <div key={i} className="log-entry">{msg}</div>
        ))}
      </div>

      {/* 游戏结束 */}
      {state.phase === GamePhase.GameOver && (
        <div className="game-over-overlay">
          <div className="game-over-card">
            <h2>🏁 本局结束</h2>
            <div className="final-scores">
              {state.players.map(p => (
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
            <div className="btn-start-wrap" onClick={() => {
              setDiceAnimDone(false);
              startGame();
            }}>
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
              <button className="btn-start">
                🀄 再来一局
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ===== 对面玩家（顶部，横排） =====
function OpponentTop({ player, isCurrent, isDealer }: {
  player: { index: number; handSize: number; melds: any[]; discards: TileCode[]; queMen: Suit | null; isHu: boolean; score: number; name: string; gender: Gender; dialect: string };
  isCurrent: boolean;
  isDealer: boolean;
}) {
  if (!player) return null;
  const icon = player.gender === 'female' ? '👩' : '👨';
  return (
    <div className={`opponent-info ${isCurrent ? 'is-current' : ''} ${player.isHu ? 'is-hu' : ''}`}>
      <div className="opponent-header">
        <span className="opponent-name">{icon} {player.name}</span>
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
      <div className="opponent-discards-row">
        {player.discards.slice(-8).map((code, i) => (
          <TileDisplay key={i} code={code} disabled size="small" />
        ))}
      </div>
    </div>
  );
}

// ===== 侧面玩家（左右，竖排） =====
function OpponentSide({ player, isCurrent, side, isDealer }: {
  player: { index: number; handSize: number; melds: any[]; discards: TileCode[]; queMen: Suit | null; isHu: boolean; score: number; name: string; gender: Gender; dialect: string };
  isCurrent: boolean;
  side: 'left' | 'right';
  isDealer: boolean;
}) {
  if (!player) return null;
  const icon = player.gender === 'female' ? '👩' : '👨';
  return (
    <div className={`opponent-side ${side} ${isCurrent ? 'is-current' : ''} ${player.isHu ? 'is-hu' : ''}`}>
      <div className="opponent-header">
        <span className="opponent-name">{icon} {player.name}</span>
        {isDealer && <span className="dealer-badge-small">庄</span>}
        <span className="opponent-score">💰{player.score}</span>
        {player.isHu && <span className="hu-badge-small">胡</span>}
        {isCurrent && <span className="turn-indicator">◀</span>}
      </div>
      <div className="side-hand-col">
        {Array.from({ length: Math.min(player.handSize, 13) }).map((_, i) => (
          <TileBack key={i} size="small" />
        ))}
      </div>
      {player.melds.length > 0 && (
        <div className="side-melds">
          {player.melds.map((meld: any, i: number) => (
            <div key={i} className="side-meld-group">
              {meld.tiles.map((code: TileCode, j: number) => (
                <TileDisplay key={j} code={code} disabled size="small" />
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="side-discards">
        {player.discards.slice(-6).map((code, i) => (
          <TileDisplay key={i} code={code} disabled size="small" />
        ))}
      </div>
    </div>
  );
}
