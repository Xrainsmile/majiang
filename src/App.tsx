import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useGame, ChatBubble, HuAnnouncement } from './hooks/useGame';
import { GamePhase, Suit, ActionType, TileCode, codeToSuit, codeToSuitValue, tileName, MeldType, FanType, DiceResult, WallSegment } from './core/types';
import { Gender } from './core/NamePool';
import { getMuted, setMuted } from './core/VoiceSystem';
import './App.css';

// ===== 番型中文名称 =====
const FAN_NAMES: Record<string, string> = {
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
function TileDisplay({ code, onClick, selected, disabled, dimmed, glowing, size = 'normal' }: {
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

// AI 个性标签配置（调试面板用）
const AI_PERSONALITY_LABEL: Record<string, { icon: string; label: string; color: string }> = {
  aggressive: { icon: '🔥', label: '激进', color: '#e74c3c' },
  conservative: { icon: '🛡️', label: '保守', color: '#3498db' },
  balanced: { icon: '⚖️', label: '均衡', color: '#2ecc71' },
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

// ===== 胡牌大展示组件 =====
function HuBanner({ announcement, onDismiss }: {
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
        {/* 顶部光效 */}
        <div className="hu-announce-glow" />

        {/* 大字标题 */}
        <div className="hu-announce-title">
          {announcement.isSelfDraw ? '🀄 自摸！' : '🏆 胡了！'}
        </div>

        {/* 玩家信息 */}
        <div className="hu-announce-player">
          <span className="hu-announce-icon">{icon}</span>
          <span className="hu-announce-name">{announcement.playerName}</span>
          <span className="hu-announce-type">{huTypeText}</span>
        </div>

        {/* 胡的牌 */}
        <div className="hu-announce-tile-wrap">
          <div className="hu-announce-tile-label">胡牌</div>
          <div className="hu-announce-tile">
            <img src={winTileUrl} alt={tileName(announcement.winTile)} draggable={false} />
          </div>
          <div className="hu-announce-tile-name">{tileName(announcement.winTile)}</div>
        </div>

        {/* 番型列表 */}
        {fanNames.length > 0 && (
          <div className="hu-announce-fans">
            {fanNames.map((name, i) => (
              <span key={i} className="hu-announce-fan-tag">{name}</span>
            ))}
          </div>
        )}

        {/* 番数 */}
        <div className="hu-announce-score">
          <span className="hu-announce-fan-num">{announcement.totalFan}</span>
          <span className="hu-announce-fan-label">番</span>
        </div>

        {/* 点炮者 */}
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

// ===== 骰子动画组件 =====
function DiceAnimation({ diceResult, onConfirm }: {
  diceResult: DiceResult;
  onConfirm: () => void;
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
      }, 600);
    }, 1800);

    return () => clearTimeout(rollTimer);
  }, [diceResult]);

  const sideNames = ['庄家(你)', '下家', '对家', '上家'];

  return (
    <div className="dice-overlay">
      <div className="dice3d-title">🎲 掷骰子</div>
      <div className="dice3d-container">
        <Dice3DCube targetValue={diceResult.die1} rolling={rolling} delay={0} />
        <Dice3DCube targetValue={diceResult.die2} rolling={rolling} delay={0.08} />
      </div>
      {showResult && (
        <>
          <div className="dice-result-info">
            <div className="dice-sum">
              {diceResult.die1} + {diceResult.die2} = <span className="dice-total">{diceResult.total}</span>
            </div>
            <div className="dice-detail">
              {sideNames[diceResult.drawSide]}方位摸牌 · 留{diceResult.startStack}墩
            </div>
          </div>
          <button className="btn-dice-confirm" onClick={onConfirm}>
            ✅ 确认开始发牌
          </button>
        </>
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
      // 缩放后修正高度，避免底部被截断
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

  // 获取性别图标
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
          {/* 左侧：左手玩家(3号) */}
          <div className="player-area player-left">
            <OpponentSide player={leftPlayer} isCurrent={state.currentPlayer === 3} side="left" isDealer={state.dealerIndex === 3} aiTag={getAITag(3)} />
          </div>

          {/* 中间：信息区 + 出牌池 */}
          <div className="center-area">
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
            {/* 中间出牌池 — 展示所有已打出的牌 */}
            <div className="discard-pool">
              {/* 上家(对面 index=2)的出牌 */}
              <div className="pool-row pool-top">
                {state.players[2]?.discards.map((code, i) => (
                  <TileDisplay key={`d2-${i}`} code={code} disabled size="small" />
                ))}
              </div>
              <div className="pool-middle-row">
                {/* 左家(index=3)的出牌 */}
                <div className="pool-col pool-left-col">
                  {state.players[3]?.discards.map((code, i) => (
                    <TileDisplay key={`d3-${i}`} code={code} disabled size="small" />
                  ))}
                </div>
                {/* 右家(index=1)的出牌 */}
                <div className="pool-col pool-right-col">
                  {state.players[1]?.discards.map((code, i) => (
                    <TileDisplay key={`d1-${i}`} code={code} disabled size="small" />
                  ))}
                </div>
              </div>
              {/* 自己(index=0)的出牌 */}
              <div className="pool-row pool-bottom">
                {state.players[0]?.discards.map((code, i) => (
                  <TileDisplay key={`d0-${i}`} code={code} disabled size="small" />
                ))}
              </div>
            </div>
          </div>

          {/* 右侧：右手玩家(1号) */}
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

          {/* 手牌 — 刚摸的牌放最右边，些微间隔并发亮 */}
          <div className="hand-area">
            {(() => {
              const drawn = state.justDrawnTile;
              // 将手牌分为普通牌和刚摸的牌
              let normalTiles = [...state.humanHand];
              let drawnTile: TileCode | null = null;
              if (drawn !== null) {
                // 从末尾找到刚摸的那张（手牌是排序的，找最后一个匹配的）
                const lastIdx = normalTiles.lastIndexOf(drawn);
                if (lastIdx !== -1) {
                  drawnTile = normalTiles.splice(lastIdx, 1)[0];
                }
              }
              return (
                <>
                  {normalTiles.map((code, i) => (
                    <TileDisplay
                      key={`hand-${code}-${i}`}
                      code={code}
                      disabled={!state.canDiscard}
                      onClick={() => state.canDiscard && discard(code)}
                    />
                  ))}
                  {drawnTile !== null && (
                    <>
                      <div className="hand-drawn-gap" />
                      <TileDisplay
                        key={`drawn-${drawnTile}`}
                        code={drawnTile}
                        disabled={!state.canDiscard}
                        onClick={() => state.canDiscard && discard(drawnTile!)}
                        glowing
                      />
                    </>
                  )}
                </>
              );
            })()}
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

      {/* 事件日志 — 已隐藏，仅 console 输出 */}

      {/* 调试面板（debug=true 时显示） */}
      {state.debugMode && state.phase !== GamePhase.Init && (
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
                {state.aiPersonalities.map(a => {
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
      )}

      {/* 胡牌大展示 */}
      {state.huAnnouncement && (
        <HuBanner
          announcement={state.huAnnouncement}
          onDismiss={dismissHuAnnouncement}
        />
      )}

      {/* 游戏结束 — 等胡牌公告消失后再显示 */}
      {state.phase === GamePhase.GameOver && !state.huAnnouncement && (
        <div className="game-over-overlay">
          <div className="game-over-card">
            <h2>{state.isLiuJu ? '🀫 流局 · 查叫结算' : '🏁 本局结束'}</h2>

            {/* 流局查叫详情 */}
            {state.isLiuJu && state.chaJiaoResults.length > 0 && (
              <div className="cha-jiao-section">
                <div className="cha-jiao-title">📋 查叫结果</div>
                {state.chaJiaoResults.map((r, i) => {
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
                      {/* 有叫时显示等哪些牌 */}
                      {r.isTing && r.waitTiles && r.waitTiles.length > 0 && (
                        <div className="cha-jiao-wait">
                          <span className="cha-jiao-wait-label">听：</span>
                          <div className="cha-jiao-wait-tiles">
                            {r.waitTiles.map((code, j) => (
                              <TileDisplay key={j} code={code} disabled size="small" />
                            ))}
                          </div>
                        </div>
                      )}
                      {/* 无叫/花猪时显示赔付 */}
                      {!r.isTing && r.penalty > 0 && (
                        <div className="cha-jiao-penalty">
                          <span className="score-negative">赔付 -{r.penalty}</span>
                        </div>
                      )}
                      {/* 有叫时显示收入（从 scoreChanges） */}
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
                {state.huResults.map((hr, i) => {
                  const huPlayer = state.players[hr.playerIndex];
                  if (!huPlayer) return null;
                  const fanNames = hr.fans.map(f => FAN_NAMES[f] || f);
                  const BASE_POINT = 5;
                  // 计算每人付的分
                  const activePayers = state.players.filter(p => !p.isHu || (p.isHu && state.huResults.findIndex(h => h.playerIndex === p.index) > i)).length;
                  return (
                    <div key={i} className={`hu-detail-row ${hr.playerIndex === 0 ? 'is-human' : ''}`}>
                      <div className="hu-detail-header">
                        <span className="hu-detail-name">{genderIcon(huPlayer.gender)} {huPlayer.name}</span>
                        <span className="hu-detail-type">{hr.isSelfDraw ? '🀄 自摸' : '🏆 点炮胡'}</span>
                      </div>
                      {/* 胡的牌 */}
                      {hr.winTile !== undefined && (
                        <div className="hu-detail-tile-row">
                          <span className="hu-detail-label">胡牌：</span>
                          <TileDisplay code={hr.winTile} disabled size="small" />
                          <span className="hu-detail-tile-name">{tileName(hr.winTile)}</span>
                        </div>
                      )}
                      {/* 番型 */}
                      <div className="hu-detail-fans">
                        <span className="hu-detail-label">番型：</span>
                        <div className="hu-detail-fan-tags">
                          {fanNames.map((name, j) => (
                            <span key={j} className="hu-detail-fan-tag">{name}</span>
                          ))}
                        </div>
                      </div>
                      {/* 计算公式 */}
                      <div className="hu-detail-calc">
                        <span className="hu-detail-label">计算：</span>
                        <span className="hu-detail-formula">
                          {hr.totalFan}番 × {BASE_POINT}底分 = {hr.totalFan * BASE_POINT}分
                          {hr.isSelfDraw ? ` × ${state.players.filter(p => p.index !== hr.playerIndex).filter(p => {
                            // 计算当时未胡的人数：在此胡牌之前还没胡的玩家
                            const huBefore = state.huResults.filter((h, idx) => idx < i).map(h => h.playerIndex);
                            return !huBefore.includes(p.index);
                          }).length}家` : ''}
                        </span>
                      </div>
                      {/* 付分详情 */}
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

            {/* 杠结算明细（刮风下雨） */}
            {state.gangSettlements && state.gangSettlements.length > 0 && (
              <div className="gang-settle-list">
                <div className="gang-settle-title">💨 刮风下雨明细</div>
                {state.gangSettlements.map((gs, i) => {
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
                🀄 开启下一局
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ===== 对面玩家（顶部，横排） =====
function OpponentTop({ player, isCurrent, isDealer, aiTag }: {
  player: { index: number; handSize: number; melds: any[]; discards: TileCode[]; queMen: Suit | null; isHu: boolean; score: number; name: string; gender: Gender; dialect: string };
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
      {/* 副露放在手牌下方（从对家视角是手牌前面，面向牌桌中间） */}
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
function OpponentSide({ player, isCurrent, side, isDealer, aiTag }: {
  player: { index: number; handSize: number; melds: any[]; discards: TileCode[]; queMen: Suit | null; isHu: boolean; score: number; name: string; gender: Gender; dialect: string };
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
      {/* 手牌+副露水平排列：左侧=手牌在左副露在右，右侧=副露在左手牌在右 */}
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
