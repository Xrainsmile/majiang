/**
 * useGame Hook —— 桥接 GameController 和 React UI
 * 将命令式的控制器转化为声明式的 React 状态
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { GameController, GameEvent } from '../core/GameController';
import {
  GameState, GamePhase, TileCode, ActionType, MeldType,
  AvailableAction, PlayerState, Suit, DiceResult, WallSegment,
  tileName, HuResult, FanType,
} from '../core/types';
import { NameEntry, Gender, assignPlayerNames } from '../core/NamePool';
import {
  VoiceConfig, assignVoiceConfigs, speakTileCall, speakRandomChat,
  speakAction, shouldChat, Dialect, preloadVoices,
  isAnySpeaking, canSpeak, VoicePriority,
} from '../core/VoiceSystem';
import { parseDebugParams, buildReplayUrl, DebugParams } from './useDebugParams';
import { AIPersonalityType } from '../core/AIEngine';

/** 玩家公开信息（含名字和语音） */
export interface PlayerUIInfo {
  index: number;
  handSize: number;
  melds: PlayerState['melds'];
  discards: TileCode[];
  queMen: Suit | null;
  isHu: boolean;
  /** 累计积分（含本局变化） */
  score: number;
  /** 本局得分变化 */
  roundScore: number;
  name: string;
  gender: Gender;
  dialect: Dialect;
}

/** 聊天气泡 */
export interface ChatBubble {
  playerIndex: number;
  text: string;
  timestamp: number;
}

/** 胡牌公告（用于全屏大展示） */
export interface HuAnnouncement {
  playerIndex: number;
  playerName: string;
  gender: Gender;
  isSelfDraw: boolean;
  winTile: TileCode;
  fans: FanType[];
  totalFan: number;
  fromPlayerName?: string;
  timestamp: number;
}

export interface GameUIState {
  /** 游戏阶段 */
  phase: GamePhase;
  /** 真人手牌 */
  humanHand: TileCode[];
  /** 四个玩家的公开信息 */
  players: PlayerUIInfo[];
  /** 当前轮到的玩家 */
  currentPlayer: number;
  /** 牌山剩余 */
  wallCount: number;
  /** 待决策操作 */
  pendingActions: AvailableAction[];
  /** 是否等待真人操作 */
  waitingForHuman: boolean;
  /** 最近事件日志 */
  eventLog: string[];
  /** 是否可出牌 */
  canDiscard: boolean;
  /** 定缺花色（已废弃） */
  humanQueMen: Suit | null;
  /** 骰子结果 */
  diceResult: DiceResult | null;
  /** 牌山分段 */
  wallSegments: WallSegment[];
  /** 发牌进度 (0~1) */
  dealingProgress: number;
  /** 庄家索引 */
  dealerIndex: number;
  /** 聊天气泡 */
  chatBubbles: ChatBubble[];
  /** 胡牌公告（全屏展示） */
  huAnnouncement: HuAnnouncement | null;
  /** 刚摸到的牌（用于高亮动画） */
  justDrawnTile: TileCode | null;
  /** 杠牌结算记录（刮风下雨明细） */
  gangSettlements: { type: string; player: number; from?: number; score: number }[];
  /** 流局查叫结果 */
  chaJiaoResults: {
    playerIndex: number;
    isTing: boolean;
    isHuaZhu: boolean;
    penalty: number;
    waitTiles?: TileCode[];
  }[];
  /** 是否流局 */
  isLiuJu: boolean;
  /** 胡牌结算记录（用于展示计分明细） */
  huResults: {
    playerIndex: number;
    fans: FanType[];
    totalFan: number;
    isSelfDraw: boolean;
    fromPlayer?: number;
    totalScore: number;
    winTile?: TileCode;
  }[];
  /** 当前局 PRNG 种子（调试用） */
  seed: number;
  /** 是否处于调试模式 */
  debugMode: boolean;
  /** AI 个性信息（调试面板展示） */
  aiPersonalities: { playerIndex: number; type: AIPersonalityType; name: string }[];
}

// ============================================================
//  积分持久化（localStorage）
// ============================================================

const STORAGE_KEY = 'majiang_scores';
const INITIAL_SCORE = 1000;

interface SavedScores {
  /** 玩家名字 → 累计积分 */
  [name: string]: number;
}

function loadScores(): SavedScores {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as SavedScores;
  } catch { /* ignore */ }
  return {};
}

function saveScores(scores: SavedScores): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(scores));
  } catch { /* ignore */ }
}

/** 获取某个角色的累计积分（不存在则返回初始值 1000） */
function getPlayerScore(saved: SavedScores, name: string): number {
  return saved[name] ?? INITIAL_SCORE;
}

export function useGame() {
  const controllerRef = useRef<GameController | null>(null);
  /** 当前玩家名字 */
  const playerNamesRef = useRef<NameEntry[]>([]);
  /** 当前玩家语音配置 */
  const voiceConfigsRef = useRef<VoiceConfig[]>([]);
  /** 各玩家本局开始时的累计积分（从 localStorage 恢复） */
  const baseScoresRef = useRef<number[]>([INITIAL_SCORE, INITIAL_SCORE, INITIAL_SCORE, INITIAL_SCORE]);
  /** URL 调试参数（只解析一次） */
  const debugParamsRef = useRef<DebugParams>(parseDebugParams());
  /** 所有活跃的 setTimeout ID（组件卸载时统一清理，防止内存泄漏） */
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const [uiState, setUIState] = useState<GameUIState>({
    phase: GamePhase.Init,
    humanHand: [],
    players: [],
    currentPlayer: 0,
    wallCount: 0,
    pendingActions: [],
    waitingForHuman: false,
    eventLog: [],
    canDiscard: false,
    humanQueMen: null,
    diceResult: null,
    wallSegments: [],
    dealingProgress: 0,
    dealerIndex: 0,
    chatBubbles: [],
    huAnnouncement: null,
    justDrawnTile: null,
    gangSettlements: [],
    chaJiaoResults: [],
    isLiuJu: false,
    huResults: [],
    seed: 0,
    debugMode: debugParamsRef.current.debug,
    aiPersonalities: [],
  });

  // 同步控制器状态到 UI
  const syncState = useCallback(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;

    const state = ctrl.getState();
    const pending = ctrl.getPendingActions();
    const isWaiting = pending.length > 0;
    const isMyTurn = state.currentPlayerIndex === 0 && state.phase === GamePhase.Playing;

    setUIState(prev => ({
      ...prev,
      phase: state.phase,
      humanHand: ctrl.getHumanHand(),
      players: state.players.map(p => {
        const nameEntry = playerNamesRef.current[p.index];
        const voiceCfg = voiceConfigsRef.current[p.index];
        return {
          index: p.index,
          handSize: p.hand.length,
          melds: p.melds,
          discards: p.discards,
          queMen: p.queMen,
          isHu: p.isHu,
          score: baseScoresRef.current[p.index] + p.score,
          roundScore: p.score,
          name: nameEntry?.name ?? (p.index === 0 ? '本' : `AI-${p.index}`),
          gender: nameEntry?.gender ?? 'male',
          dialect: voiceCfg?.dialect ?? 'zigong',
        };
      }),
      currentPlayer: state.currentPlayerIndex,
      wallCount: state.wall.length,
      pendingActions: pending,
      waitingForHuman: isWaiting,
      canDiscard: isMyTurn && !isWaiting,
      humanQueMen: state.players[0].queMen,
      diceResult: state.diceResult,
      wallSegments: state.wallSegments,
      dealerIndex: state.dealerIndex,
      gangSettlements: state.gangSettlements.map(gs => ({
        type: gs.type,
        player: gs.player,
        from: gs.from,
        score: gs.score,
      })),
      chaJiaoResults: prev.chaJiaoResults,
      isLiuJu: prev.isLiuJu,
      huResults: prev.huResults,
      seed: ctrl.getSeed(),
      debugMode: prev.debugMode,
      aiPersonalities: ctrl.getAIPersonalities(),
    }));
  }, []);

  // 安全的 setTimeout 包装：自动跟踪 ID，完成后自动移除
  const safeTimeout = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, ms);
    timersRef.current.add(id);
    return id;
  }, []);

  // 添加事件日志
  const addLog = useCallback((msg: string) => {
    setUIState(prev => ({
      ...prev,
      eventLog: [...prev.eventLog.slice(-30), msg],
    }));
  }, []);

  // 添加聊天气泡
  const addChatBubble = useCallback((playerIndex: number, text: string) => {
    const bubble: ChatBubble = { playerIndex, text, timestamp: Date.now() };
    setUIState(prev => ({
      ...prev,
      chatBubbles: [...prev.chatBubbles.slice(-8), bubble],
    }));
    // 3秒后移除（使用 safeTimeout 防止泄漏）
    safeTimeout(() => {
      setUIState(prev => ({
        ...prev,
        chatBubbles: prev.chatBubbles.filter(b => b !== bubble),
      }));
    }, 3000);
  }, [safeTimeout]);

  // 初始化控制器
  useEffect(() => {
    const dp = debugParamsRef.current;
    const ctrl = new GameController(dp.aiDelay !== null ? dp.aiDelay : 600);
    controllerRef.current = ctrl;

    // 应用 URL 调试参数
    if (dp.seed > 0) {
      ctrl.setSeed(dp.seed);
    }
    if (dp.aiPersonalities) {
      ctrl.configureAI(dp.aiPersonalities);
    }

    ctrl.on((event: GameEvent) => {
      // 每个事件都同步状态
      syncState();

      // 记录日志
      switch (event.type) {
        case 'dice_roll':
          if (event.data?.diceResult) {
            const d = event.data.diceResult;
            addLog(`🎲 掷骰子: ${d.die1} + ${d.die2} = ${d.total}`);
          }
          break;
        case 'wall_built':
          addLog('🧱 码牌完成');
          break;
        case 'dealing_progress':
          setUIState(prev => ({
            ...prev,
            dealingProgress: event.data?.progress ?? 0,
          }));
          break;
        case 'deal_complete':
          addLog('🀄 发牌完成，游戏开始！');
          break;
        case 'draw': {
          // 记录刚摸的牌用于高亮和动画
          if (event.data?.playerIndex === 0 && event.data?.tile !== undefined) {
            const drawnTile = event.data.tile;
            setUIState(prev => ({
              ...prev,
              justDrawnTile: drawnTile,
            }));
            // 2秒后清除高亮（用闭包确保只清除当次的）
            safeTimeout(() => {
              setUIState(prev => {
                // justDrawnTile 没变化时才清除
                if (prev.justDrawnTile === drawnTile) {
                  return { ...prev, justDrawnTile: null };
                }
                return prev;
              });
            }, 2000);
          }
          break;
        }
        case 'discard': {
          const pIdx = event.data.playerIndex;
          const pName = playerNamesRef.current[pIdx]?.name ?? `玩家${pIdx}`;
          const tCode = event.data.tile as TileCode | undefined;
          addLog(`${pName} 打出 ${event.data.tileName}`);
          // 出牌时清除摸牌高亮
          if (pIdx === 0) {
            setUIState(prev => ({ ...prev, justDrawnTile: null }));
          }
          // 报牌语音（最高优先级，始终播放）
          const vc = voiceConfigsRef.current[pIdx];
          if (vc && tCode !== undefined) {
            speakTileCall(tCode, vc);
          }
          // 随机聊天（6%概率，且需要没人在说话）
          if (vc && shouldChat()) {
            safeTimeout(() => {
              // 延迟后再次检查是否有人在说话
              if (!isAnySpeaking()) {
                const chatText = speakRandomChat(vc);
                if (chatText) addChatBubble(pIdx, chatText);
              }
            }, 800);
          }
          break;
        }
        case 'peng': {
          const pIdx2 = event.data.playerIndex;
          const pName2 = playerNamesRef.current[pIdx2]?.name ?? `玩家${pIdx2}`;
          addLog(`${pName2} 碰！`);
          const vc2 = voiceConfigsRef.current[pIdx2];
          if (vc2) {
            const actionText = speakAction('peng', vc2);
            if (actionText) addChatBubble(pIdx2, actionText);
          }
          break;
        }
        case 'gang': {
          const pIdx3 = event.data.playerIndex;
          const pName3 = playerNamesRef.current[pIdx3]?.name ?? `玩家${pIdx3}`;
          addLog(`${pName3} 杠！`);
          const vc3 = voiceConfigsRef.current[pIdx3];
          if (vc3) {
            const actionText = speakAction('gang', vc3);
            if (actionText) addChatBubble(pIdx3, actionText);
          }
          break;
        }
        case 'hu': {
          const pIdx4 = event.data.playerIndex;
          const pName4 = playerNamesRef.current[pIdx4]?.name ?? `玩家${pIdx4}`;
          const isSelf = event.data.isSelfDraw;
          const huResult = event.data.huResult as HuResult;
          addLog(`🎉 ${pName4} ${isSelf ? '自摸' : '胡牌'}！`);
          const vc4 = voiceConfigsRef.current[pIdx4];
          if (vc4) {
            const actionText = speakAction(isSelf ? 'hu_self' : 'hu', vc4);
            if (actionText) addChatBubble(pIdx4, actionText);
          }
          // 设置胡牌公告（全屏大展示）
          const fromIdx = event.data.fromPlayer;
          const fromName = fromIdx !== undefined ? (playerNamesRef.current[fromIdx]?.name ?? `玩家${fromIdx}`) : undefined;
          const huTimestamp = Date.now();
          setUIState(prev => ({
            ...prev,
            huAnnouncement: {
              playerIndex: pIdx4,
              playerName: pName4,
              gender: playerNamesRef.current[pIdx4]?.gender ?? 'male',
              isSelfDraw: isSelf,
              winTile: event.data.winTile,
              fans: huResult.fans ?? [],
              totalFan: huResult.totalFan ?? 1,
              fromPlayerName: fromName,
              timestamp: huTimestamp,
            },
          }));
          // 5秒后自动关闭公告
          safeTimeout(() => {
            setUIState(prev => ({
              ...prev,
              huAnnouncement: prev.huAnnouncement?.timestamp === huTimestamp ? null : prev.huAnnouncement,
            }));
          }, 5000);
          // 点炮者的反应（延迟后检查是否可以说话）
          if (!isSelf && fromIdx !== undefined) {
            const vcFrom = voiceConfigsRef.current[fromIdx];
            if (vcFrom) {
              safeTimeout(() => {
                if (canSpeak(VoicePriority.Action)) {
                  const dpText = speakAction('dianpao', vcFrom);
                  if (dpText) addChatBubble(fromIdx, dpText);
                }
              }, 1000);
            }
          }
          break;
        }
        case 'liu_ju': {
          addLog('流局！查叫结算中...');
          // 将查叫结果更新到 UI 状态
          const ljSettlement = event.data?.settlement;
          if (ljSettlement?.chaJiaoResults) {
            setUIState(prev => ({
              ...prev,
              chaJiaoResults: ljSettlement.chaJiaoResults.map((r: any) => ({
                playerIndex: r.playerIndex,
                isTing: r.isTing,
                isHuaZhu: r.isHuaZhu,
                penalty: r.penalty,
                waitTiles: r.waitTiles,
              })),
              isLiuJu: true,
            }));
          }
          // 只让1个人说话（避免多人同时说流局语音）
          const ljCandidates = [0, 1, 2, 3].filter(() => Math.random() < 0.4);
          if (ljCandidates.length > 0) {
            const ljIdx = ljCandidates[0]; // 只取第一个
            const vcL = voiceConfigsRef.current[ljIdx];
            if (vcL) {
              safeTimeout(() => {
                const ljText = speakAction('liuju', vcL);
                if (ljText) addChatBubble(ljIdx, ljText);
              }, 300);
            }
          }
          break;
        }
        case 'round_end': {
          // 将胡牌明细更新到 UI 状态
          const settlement = controllerRef.current?.getSettlement();
          if (settlement?.huResults && settlement.huResults.length > 0) {
            setUIState(prev => ({
              ...prev,
              huResults: settlement.huResults.map((hr: any) => ({
                playerIndex: hr.playerIndex,
                fans: hr.huResult?.fans ?? [],
                totalFan: hr.huResult?.totalFan ?? 1,
                isSelfDraw: hr.isSelfDraw ?? false,
                fromPlayer: hr.fromPlayer,
                totalScore: hr.totalScore ?? 0,
                winTile: hr.huResult?.winTile,
              })),
            }));
          }
          // 将本局得分叠加到累计积分并持久化
          const names = playerNamesRef.current;
          const state = controllerRef.current?.getState();
          if (names.length > 0 && state) {
            const saved = loadScores();
            for (let i = 0; i < names.length; i++) {
              const base = baseScoresRef.current[i];
              const roundDelta = state.players[i]?.score ?? 0;
              saved[names[i].name] = base + roundDelta;
            }
            saveScores(saved);
          }
          addLog('本局结束！');
          break;
        }
        case 'wait_action':
          if (event.data?.playerIndex === 0) {
            addLog('轮到你操作，请选择...');
          }
          break;
      }
    });

    return () => {
      controllerRef.current = null;
      // 清理所有活跃的 timer，防止内存泄漏
      for (const id of timersRef.current) {
        clearTimeout(id);
      }
      timersRef.current.clear();
    };
  }, [syncState, addLog, addChatBubble, safeTimeout]);

  // ===== 操作接口 =====

  const startGame = useCallback(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;

    // 连局时沿用上局名字，首局才分配随机名字
    if (playerNamesRef.current.length === 0) {
      playerNamesRef.current = assignPlayerNames();
    }
    const names = playerNamesRef.current;

    // 从 localStorage 读取累计积分
    const saved = loadScores();
    baseScoresRef.current = names.map(n => getPlayerScore(saved, n.name));

    // 分配语音配置
    const genders = names.map(n => n.gender);
    const voiceConfigs = assignVoiceConfigs(genders);
    voiceConfigsRef.current = voiceConfigs;

    // 预加载音频文件
    preloadVoices(voiceConfigs);

    ctrl.startNewRound(0);
    setUIState(prev => ({
      ...prev,
      eventLog: [],
      chatBubbles: [],
      chaJiaoResults: [],
      isLiuJu: false,
      huResults: [],
    }));
    syncState();
  }, [syncState]);

  const discard = useCallback((tile: TileCode) => {
    controllerRef.current?.humanDiscard(tile);
    syncState();
  }, [syncState]);

  const doAction = useCallback((action: ActionType, tile?: TileCode, gangType?: MeldType) => {
    controllerRef.current?.humanAction(action, tile, gangType);
    syncState();
  }, [syncState]);

  const dismissHuAnnouncement = useCallback(() => {
    setUIState(prev => ({ ...prev, huAnnouncement: null }));
  }, []);

  const confirmDice = useCallback(() => {
    controllerRef.current?.confirmDice();
    syncState();
  }, [syncState]);

  return {
    state: uiState,
    startGame,
    discard,
    doAction,
    dismissHuAnnouncement,
    confirmDice,
    debugParams: debugParamsRef.current,
    buildReplayUrl,
  };
}
