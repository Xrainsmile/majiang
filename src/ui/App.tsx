import { useEffect, useMemo, useRef, useState } from 'react';
import { SICHUAN_72, SICHUAN_108, type RuleConfig } from '../engine/rules';
import { kindOfInstance, tileLabel, type SuitName } from '../engine/tiles';
import type { AILevel } from '../ai/levels';
import { AIClient } from '../ai/client';
import { TableScene } from '../render/table';
import { Sfx } from '../audio/sfx';
import { Voice } from '../audio/voice';
import { listMatches, loadOrCreatePlayerId, loadProfileAsync, onProfileSaved, saveProfileAsync, shortPlayerId, type MatchRecord, type PlayerProfile } from '../storage/db';
import {
  afterLocalSave,
  onSyncPhase,
  presetFamilyKey,
  readSyncConfig,
  syncOnLaunch,
  syncPhase,
  writeSyncConfig,
  type SyncPhase,
} from '../storage/sync';
import { assessIdentity, identityTitle, rankChangeLine } from '../player/identity';
import { growthCaption, growthProgress, levelLabel, type GrowthProgress, type RoundGrowth } from '../player/growth';
import {
  AVATAR_FRAMES,
  TABLE_THEMES,
  avatarGlyph,
  buyCosmetic,
  equipCosmetic,
  frameById,
  themeById,
} from '../player/cosmetics';
import {
  RELIEF_BEANS,
  canTakeRelief,
  claimDailyRewards,
  dailyCapsules,
  pendingDailyRewards,
  rollDaily,
  takeRelief,
  todayKey,
} from '../player/daily';
import { applyUpdate, isOfflineReady, onOfflineReady, onUpdateAvailable } from '../pwa/register';
import { loadVoiceChoice, RANDOM_VOICE_IDS, saveVoiceChoice, type VoiceChoice } from '../audio/packs';
import { ThemeArtwork } from '../player/themeArtwork';
import { GameController, loadProfile, type Speed, type UIState } from './controller';
import { ReviewModal } from './ReviewModal';
import { StatsModal } from './StatsModal';

type Screen = 'menu' | 'game';

const MODES: { cfg: RuleConfig; title: string; desc: string }[] = [
  {
    cfg: SICHUAN_72,
    title: SICHUAN_72.name,
    desc: '72 张 · 牌山仅 19 张 · 不定缺 · 高番快节奏',
  },
  {
    cfg: SICHUAN_108,
    title: SICHUAN_108.name,
    desc: '108 张 · 换三张 · 定缺 · 查花猪 / 查大叫 / 退税',
  },
];

const LEVELS: { id: AILevel; label: string }[] = [
  { id: 'easy', label: '入门' },
  { id: 'medium', label: '进阶' },
  { id: 'master', label: '大师' },
];

const SUIT_CLASS: Record<string, string> = { wan: 'wan', tiao: 'tiao', tong: 'tong' };
const SUIT_NAME: Record<string, string> = { wan: '万', tiao: '条', tong: '筒' };
const SPEED_LABEL: Record<Speed, string> = { fast: '快速', normal: '正常速', slow: '慢速' };
const NEXT_SPEED: Record<Speed, Speed> = { fast: 'normal', normal: 'slow', slow: 'fast' };

/** HUD 铭牌方位：0 下 / 1 右 / 2 上 / 3 左 */
const SEAT_POS = ['bottom', 'right', 'top', 'left'] as const;

export function App(): React.JSX.Element {
  const [screen, setScreen] = useState<Screen>('menu');
  const [modeId, setModeId] = useState<string>(MODES[0].cfg.id);
  const [level, setLevel] = useState<AILevel>('medium');
  const [speed, setSpeed] = useState<Speed>('normal');
  const [sound, setSound] = useState(true);
  const [voiceChoice, setVoiceChoice] = useState<VoiceChoice>(() => loadVoiceChoice());
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1_000_000_000) + 1);
  const [round, setRound] = useState(1);
  const [dealer, setDealer] = useState(0);

  const mode = useMemo(() => MODES.find((m) => m.cfg.id === modeId) ?? MODES[0], [modeId]);

  if (screen === 'menu') {
    return (
      <>
        <div className='rotate-hint'>
          <div>请将 iPad 横屏使用</div>
        </div>
        <Menu
          modeId={modeId}
          level={level}
          sound={sound}
          speed={speed}
          voiceChoice={voiceChoice}
          onMode={setModeId}
          onLevel={setLevel}
          onSound={setSound}
          onSpeed={setSpeed}
          onVoice={(choice) => {
            setVoiceChoice(choice);
            saveVoiceChoice(choice);
          }}
          onStart={() => {
            setSeed((s) => s + 1);
            setRound(1);
            setDealer(0);
            setScreen('game');
          }}
        />
      </>
    );
  }

  return (
    <>
      <div className='rotate-hint'>
        <div>请将 iPad 横屏使用</div>
      </div>
      <GameScreen
        key={`${mode.cfg.id}-${level}-${seed}-${round}`}
        cfg={mode.cfg}
        level={level}
        seed={seed}
        round={round}
        dealer={dealer}
        speed={speed}
        sound={sound}
        voiceChoice={voiceChoice}
        onSpeed={setSpeed}
        onSound={setSound}
        onExit={() => setScreen('menu')}
        onNext={() => {
          // 再来一局：连续轮庄（庄家下移一位）
          setSeed((s) => s + 1);
          setRound((r) => r + 1);
          setDealer((d) => (d + 1) % 4);
        }}
      />
    </>
  );
}

interface MenuProps {
  modeId: string;
  level: AILevel;
  sound: boolean;
  speed: Speed;
  voiceChoice: VoiceChoice;
  onMode: (id: string) => void;
  onLevel: (l: AILevel) => void;
  onSound: (v: boolean) => void;
  onSpeed: (s: Speed) => void;
  onVoice: (choice: VoiceChoice) => void;
  onStart: () => void;
}

function Menu(props: MenuProps): React.JSX.Element {
  const [profile, setProfile] = useState(() => loadProfile());
  const [showCosmetics, setShowCosmetics] = useState(false);
  const [showArchive, setShowArchive] = useState(false);
  const [syncNote, setSyncNote] = useState<SyncPhase>(() => syncPhase());
  const [giftNote, setGiftNote] = useState('');
  const [offlineReady, setOfflineReady] = useState(() => isOfflineReady());
  const [updateReady, setUpdateReady] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [reviewRecord, setReviewRecord] = useState<MatchRecord | null>(null);
  const [shortId, setShortId] = useState('------');
  const [identity, setIdentity] = useState(() => assessIdentity([]));
  const [identityTick, setIdentityTick] = useState(0);

  useEffect(() => onOfflineReady(setOfflineReady), []);
  useEffect(() => {
    const stopSaved = onProfileSaved((next) => {
      afterLocalSave(next);
    });
    const stopPhase = onSyncPhase((next) => setSyncNote(next));
    let alive = true;
    void syncOnLaunch().then(() => {
      if (alive) setProfile(loadProfile());
    });
    return () => {
      alive = false;
      stopSaved();
      stopPhase();
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = themeById(profile.cosmetics.table).id;
  }, [profile.cosmetics.table]);
  useEffect(() => onUpdateAvailable(() => setUpdateReady(true)), []);

  useEffect(() => {
    let alive = true;
    void loadProfileAsync()
      .then((next) => {
        if (alive) setProfile(next);
      })
      .catch(() => {
        // 读不出来就继续显示手头的数字，开局结算时还会再合并
      });
    return () => {
      alive = false;
    };
  }, []);

  // 战绩面板改过虚拟豆、或从牌局回到菜单后，重新读取最新档案
  const refreshProfile = (): void => {
    setProfile(loadProfile());
    setIdentityTick((n) => n + 1);
  };

  useEffect(() => {
    let alive = true;
    void (async () => {
      let nextId = '------';
      try {
        nextId = shortPlayerId((await loadOrCreatePlayerId()).id);
      } catch {
        nextId = '------';
      }
      if (!alive) return;
      setShortId(nextId);
      setIdentity(assessIdentity([]));
      try {
        const matches = await listMatches();
        if (!alive) return;
        setIdentity(assessIdentity(matches));
      } catch {
        if (!alive) return;
        setIdentity(assessIdentity([]));
      }
    })();
    return () => {
      alive = false;
    };
  }, [identityTick]);

  const themeId = themeById(profile.cosmetics.table).id;
  const frameColor = frameById(profile.cosmetics.frame).color;
  const beansLabel = profile.beans.toLocaleString('zh-CN');

  return (
    <div className='menu'>
      <div className='menu-art' aria-hidden='true'>
        <ThemeArtwork themeId={themeId} variant='backdrop' />
      </div>
      <div className='menu-card'>
        {updateReady ? (
          <button type='button' className='update-banner' onClick={() => applyUpdate()}>
            发现新版本，点这里更新（记录和豆子不会丢）
          </button>
        ) : null}
        <header className='menu-top'>
          <div className='menu-brand'>
            <h1>四川麻将</h1>
            <p className='sub'>
              <span>单机离线 · 血战到底</span>
              <span className={`status-pill${offlineReady ? ' on' : ''}`}>
                {offlineReady ? '已就绪 · 可断网' : '仅存本机'}
              </span>
            </p>
          </div>
          <div className='menu-utils'>
            <button className='btn' onClick={() => setShowArchive(true)}>
              角色与存档
            </button>
            <button className='btn' onClick={() => setShowCosmetics(true)}>
              茶馆装扮
            </button>
            <button className='btn' onClick={() => setShowStats(true)}>
              战绩与牌谱
            </button>
          </div>
        </header>

        <div className='menu-columns'>
          <section className='menu-panel' aria-label='牌友档案与今日目标'>
            <h2>牌友档案与今日目标</h2>
            <div className='player-card'>
              <span className='avatar-badge' style={{ borderColor: frameColor }}>
                {avatarGlyph(profile.avatar)}
              </span>
              <div className='player-meta'>
                <div className='player-name'>{profile.name}</div>
                <div className='player-beans'>
                  <span>虚拟豆</span>
                  <strong>{beansLabel}</strong>
                </div>
                <div className='player-record'>
                  {profile.wins} 胜 / {profile.games} 局
                </div>
              </div>
            </div>
            <MenuGrowth xp={profile.xp} />
            <DailyRow profile={profile} onProfile={setProfile} onNote={setGiftNote} />
            {giftNote ? <p className='gift-note'>{giftNote}</p> : null}
            <p className='identity-foot'>{identityTitle(shortId, identity)}</p>
          </section>

          <section className='menu-panel menu-play' aria-label='选择玩法与开局'>
            <h2>选择玩法与开局</h2>
            <div className='mode-grid'>
              {MODES.map((m) => (
                <button
                  key={m.cfg.id}
                  className={`mode${props.modeId === m.cfg.id ? ' active' : ''}`}
                  onClick={() => props.onMode(m.cfg.id)}
                >
                  <div className='title'>{m.title}</div>
                  <div className='desc'>{m.desc}</div>
                </button>
              ))}
            </div>
            <div className='settings-panel'>
              <div className='setting-row'>
                <div className='setting-label'>AI 难度</div>
                <div className='level-row'>
                  {LEVELS.map((l) => (
                    <button
                      key={l.id}
                      className={`chip${props.level === l.id ? ' active' : ''}`}
                      onClick={() => props.onLevel(l.id)}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className='setting-row'>
                <div className='setting-label'>出牌速度与声音</div>
                <div className='level-row'>
                  {(['fast', 'normal', 'slow'] as Speed[]).map((s) => (
                    <button key={s} className={`chip${props.speed === s ? ' active' : ''}`} onClick={() => props.onSpeed(s)}>
                      {s === 'fast' ? '快' : s === 'normal' ? '正常' : '慢'}
                    </button>
                  ))}
                  <button className={`chip${props.sound ? ' active' : ''}`} onClick={() => props.onSound(!props.sound)}>
                    {props.sound ? '声音开' : '声音关'}
                  </button>
                </div>
              </div>
              <div className='setting-row'>
                <div className='setting-label'>自己：橘鸦 · 对手语音</div>
                <div className='level-row'>
                  <button
                    className={`chip${props.voiceChoice === 'random' ? ' active' : ''}`}
                    onClick={() => props.onVoice('random')}
                  >
                    随机{RANDOM_VOICE_IDS.length}选3
                  </button>
                  <button
                    className={`chip${props.voiceChoice === 'default' ? ' active' : ''}`}
                    onClick={() => props.onVoice('default')}
                  >
                    橘鸦
                  </button>
                </div>
              </div>
            </div>
            <button className='btn primary start-btn' onClick={props.onStart}>
              开始对局
            </button>
          </section>
        </div>
      </div>
      {showStats ? (
        <StatsModal
          onClose={() => {
            setShowStats(false);
            refreshProfile();
          }}
          onReview={(record) => setReviewRecord(record)}
          onProfileChange={refreshProfile}
        />
      ) : null}
      {showArchive ? (
        <ArchiveModal
          phase={syncNote}
          onClose={() => setShowArchive(false)}
          onSynced={() => setProfile(loadProfile())}
        />
      ) : null}
      {showCosmetics ? (
        <CosmeticsModal
          profile={profile}
          onClose={() => setShowCosmetics(false)}
          onProfile={setProfile}
        />
      ) : null}
      {reviewRecord ? <ReviewModal record={reviewRecord} onClose={() => setReviewRecord(null)} /> : null}
      <span className='app-version'>{__APP_VERSION__}</span>
    </div>
  );
}

interface GameScreenProps {
  cfg: RuleConfig;
  level: AILevel;
  seed: number;
  round: number;
  dealer: number;
  speed: Speed;
  sound: boolean;
  voiceChoice: VoiceChoice;
  onSpeed: (s: Speed) => void;
  onSound: (v: boolean) => void;
  onExit: () => void;
  onNext: () => void;
}

function GameScreen(props: GameScreenProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<GameController | null>(null);
  const sfxRef = useRef<Sfx | null>(null);
  const voiceRef = useRef<Voice | null>(null);
  const [ui, setUi] = useState<UIState | null>(null);
  const hasTing = Boolean(ui?.ting.length);
  const [tingPanel, setTingPanel] = useState<'first' | 'closed' | 'open'>('first');
  const tingSeen = useRef(false);
  useEffect(() => {
    if (!hasTing) {
      if (tingSeen.current) setTingPanel('closed');
      return;
    }
    tingSeen.current = true;
    if (tingPanel !== 'first') return;
    const timer = window.setTimeout(() => setTingPanel('closed'), 3000);
    return () => window.clearTimeout(timer);
  }, [hasTing, tingPanel]);
  const [error, setError] = useState<string | null>(null);
  const [showReview, setShowReview] = useState(false);
  const [rankChange, setRankChange] = useState<string | null>(null);
  const [seatVoices, setSeatVoices] = useState<readonly (string | null)[]>([]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let scene: TableScene | null = null;

    const sfx = new Sfx();
    const voice = new Voice({ choice: props.voiceChoice });
    voice.onPack = (names) => {
      if (!cancelled) setSeatVoices(names);
    };
    sfxRef.current = sfx;
    voiceRef.current = voice;

    // AI 放进 Worker 线程，保证牌桌动画不掉帧；创建失败时控制器自动退回主线程
    let ai: AIClient | null = null;
    try {
      ai = new AIClient(new Worker(new URL('../ai/worker.ts', import.meta.url), { type: 'module' }));
    } catch (e) {
      console.warn('AI Worker 创建失败，使用主线程决策：', e);
    }

    void (async () => {
      try {
        const theme = themeById(loadProfile().cosmetics.table);
        scene = await TableScene.create(host, props.cfg.suits, theme.tableBg, theme.id);
        if (cancelled) {
          scene.destroy();
          return;
        }
        const controller = new GameController(
          props.cfg,
          props.seed,
          props.level,
          scene,
          sfx,
          voice,
          ai,
          { dealer: props.dealer, round: props.round },
        );
        controller.speed = props.speed;
        controller.onChange = (s) => setUi(s);
        controllerRef.current = controller;
        controller.start();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();

    return () => {
      cancelled = true;
      voice.enabled = false;
      ai?.dispose();
      controllerRef.current?.dispose();
      controllerRef.current = null;
      scene?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.cfg.id, props.level, props.seed, props.round, props.dealer]);

  useEffect(() => {
    if (controllerRef.current) controllerRef.current.speed = props.speed;
  }, [props.speed]);

  useEffect(() => {
    if (sfxRef.current) sfxRef.current.enabled = props.sound;
    if (voiceRef.current) voiceRef.current.enabled = props.sound;
  }, [props.sound]);

  useEffect(() => {
    const record = ui?.lastRecord;
    if (!record) return;
    let alive = true;
    void listMatches()
      .then((all) => {
        if (!alive) return;
        const prior = all.filter((row) => row.id !== record.id);
        const before = assessIdentity(prior).rank;
        const after = assessIdentity([...prior, record]).rank;
        setRankChange(rankChangeLine(before, after));
      })
      .catch(() => {
        if (!alive) return;
        setRankChange(rankChangeLine(assessIdentity([]).rank, assessIdentity([record]).rank));
      });
    return () => {
      alive = false;
    };
  }, [ui?.lastRecord]);

  const c = controllerRef.current;
  const suits: readonly SuitName[] = props.cfg.suits;

  return (
    <div className='app'>
      <div className='stage' ref={hostRef} />
      <div className='hud'>
        <div className='topbar'>
          <div className='pill'>
            {props.cfg.name} · 第 {props.round} 局 · 豆 {ui?.profile.beans ?? loadProfile().beans}
            {seatVoices.length > 0 && new Set(seatVoices.filter(Boolean)).size === 1 ? ` · ${seatVoices[0]}` : ''}
          </div>
          <div className='topbar-btns'>
            <button className='btn ghost' onClick={() => props.onSpeed(NEXT_SPEED[props.speed])}>
              {SPEED_LABEL[props.speed]}
            </button>
            <button className='btn ghost' onClick={() => props.onSound(!props.sound)}>
              {props.sound ? '静音' : '开声'}
            </button>
            <button className='btn ghost' onClick={props.onExit}>
              退出
            </button>
          </div>
        </div>

        {/* 四家座位铭牌 HUD：座位名 / 本局盈亏 / 庄标 / 缺门角标 / 已胡 / 当前行动高亮 */}
        {ui?.seats.map((s, seat) => (
          <div key={seat} className={`seat-plate ${SEAT_POS[seat]}${s.acting ? ' acting' : ''}`}>
            <span className='name'>{s.label}</span>
            {new Set(seatVoices.filter(Boolean)).size > 1 && seatVoices[seat] ? (
              <span className='tag voice'>{seatVoices[seat]}</span>
            ) : null}
            {s.isDealer ? <span className='tag dealer'>庄</span> : null}
            {s.dingque >= 0 ? (
              <span className={`tag dq ${SUIT_CLASS[suits[s.dingque] ?? ''] ?? ''}`}>缺{SUIT_NAME[suits[s.dingque] ?? ''] ?? ''}</span>
            ) : null}
            {s.won ? <span className='tag won'>已胡</span> : null}
            <span className={`delta${s.balance >= 0 ? ' pos' : ' neg'}`}>{s.balance > 0 ? `+${s.balance}` : s.balance}</span>
          </div>
        ))}

        {ui?.banner ? <div className='banner'>{ui.banner}</div> : null}

        {/* 换三张：浮条位于牌桌中上方，不遮挡手牌 */}
        {ui && ui.phase === 'swap' ? (
          <div className='strip'>
            <div className='strip-title'>换三张 · 已选 {ui.swapSelected.length}/3</div>
            <div className='strip-names'>
              {ui.swapNames.length > 0 ? ui.swapNames.join(' · ') : '点击手牌选择 3 张同一花色的牌'}
            </div>
            <div className='row'>
              <button className='btn' onClick={() => c?.smartSwap()}>
                智能选牌
              </button>
              <button className='btn primary' disabled={ui.swapSelected.length !== 3} onClick={() => c?.submitSwap()}>
                确认换牌
              </button>
            </div>
          </div>
        ) : null}

        {/* 定缺：浮条位于牌桌中上方，每个花色显示张数并标注推荐 */}
        {ui && ui.phase === 'dingque' ? (
          <div className='strip'>
            <div className='strip-title'>定缺 · 缺门牌必须打完才能胡牌</div>
            <div className='row'>
              {ui.dingque.map((d) => (
                <button
                  key={d.suit}
                  className={`btn primary dq-btn ${SUIT_CLASS[suits[d.suit] ?? ''] ?? ''}`}
                  onClick={() => c?.submitDingque(d.suit)}
                >
                  缺{d.label}（{d.count}张）{d.recommended ? <span className='rec'>推荐</span> : null}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {hasTing && tingPanel === 'closed' ? (
          <button className='ting-alert' aria-label='展开听牌提示' onClick={() => setTingPanel('open')}>
            !
          </button>
        ) : null}
        {ui && hasTing && tingPanel !== 'closed' ? (
          <div className={`ting${ui.actions.length ? ' above-actions' : ''}`}>
            <button className='ting-close' aria-label='收起听牌提示' onClick={() => setTingPanel('closed')}>×</button>
            <h4>
              听牌 ·{' '}
              {ui.ting[0].discardTile === null
                ? '当前可胡'
                : `打出 ${tileLabel(suits, kindOfInstance(ui.ting[0].discardTile))} 后可胡`}
            </h4>
            <div className='ting-list'>
              {ui.ting.map((t) => (
                <div className='ting-item' key={t.kind}>
                  <span className='ting-tile'>{tileLabel(suits, t.kind)}</span>
                  <span className='left'>剩 {t.remaining}</span>
                  <span className='fan'>
                    {t.fan.items.map((i) => i.name).join('+')} {t.fan.fan}番
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {ui && ui.acting && ui.actions.length > 0 ? (
          <div className='actions'>
            {ui.actions.map((a) => (
              <button
                key={`${a.type}-${a.kind ?? ''}`}
                className={`btn ${a.type === 'zimo' || a.type === 'ron' ? 'hu' : a.type === 'pong' ? 'pong' : a.type === 'pass' ? '' : 'gang'}`}
                onClick={() => c?.act(a.type, a.kind)}
              >
                {a.label}
              </button>
            ))}
          </div>
        ) : null}

        {ui && ui.phase === 'ended' ? (
          <div className='panel result'>
            <ResultPanel
              ui={ui}
              onExit={props.onExit}
              onNext={props.onNext}
              onRefill={() => c?.refillBeans()}
              onReview={() => setShowReview(true)}
              rankChange={rankChange}
            />
          </div>
        ) : null}

        {error ? (
          <div className='panel'>
            <h3>渲染初始化失败</h3>
            <p className='hint'>{error}</p>
          </div>
        ) : null}
      </div>
      {showReview ? (
        <ReviewModal game={controllerRef.current?.game} level={props.level} onClose={() => setShowReview(false)} />
      ) : null}
    </div>
  );
}

function ResultPanel({
  ui,
  onExit,
  onNext,
  onRefill,
  onReview,
  rankChange,
}: {
  ui: UIState;
  onExit: () => void;
  onNext: () => void;
  onRefill: () => void;
  onReview: () => void;
  rankChange: string | null;
}): React.JSX.Element {
  const growth = ui.growth;
  return (
    <>
      {growth?.breakdown.leveledUp ? (
        <div className='level-up-banner'>
          恭喜升级！{levelLabel(growth.breakdown.before)} → {levelLabel(growth.breakdown.after)}
        </div>
      ) : null}
      {ui.honors.map((item) => (
        <div className='honor-banner' key={item.id}>
          {item.title} · {item.detail}
        </div>
      ))}
      <h3>本局结算</h3>
      <table>
        <thead>
          <tr>
            <th>座位</th>
            <th>胡牌</th>
            <th>番型</th>
            <th>得分</th>
          </tr>
        </thead>
        <tbody>
          {ui.balances.map((b, seat) => {
            const win = ui.wins.find((w) => w.seat === seat);
            return (
              <tr key={seat}>
                <td>{ui.seats[seat].label}</td>
                <td>{win ? (win.zimo ? '自摸' : '点炮') : '-'}</td>
                <td>{win ? win.items.join('、') : '-'}</td>
                <td className={b >= 0 ? 'pos' : 'neg'}>{b > 0 ? `+${b}` : b}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className='hint'>
        累计虚拟豆 {ui.profile.beans} · 战绩 {ui.profile.wins}/{ui.profile.games} 局
      </p>
      {growth ? <RoundGrowthView growth={growth} /> : null}
      {rankChange ? <p className='hint'>{rankChange}</p> : null}
      <div className='row' style={{ justifyContent: 'flex-end' }}>
        {ui.profile.beans <= 0 ? (
          canTakeRelief(ui.profile.beans, rollDaily(ui.profile.dailyState, todayKey())) ? (
            <button className='btn' onClick={onRefill}>
              领救济豆 +{RELIEF_BEANS}
            </button>
          ) : (
            <p className='hint'>今天的救济豆领过了，明天再来。这局还能接着打。</p>
          )
        ) : null}
        <button className='btn' onClick={onExit}>
          返回菜单
        </button>
        <button className='btn' onClick={onReview}>
          复盘本局
        </button>
        <button className='btn primary' onClick={onNext}>
          再来一局
        </button>
      </div>
    </>
  );
}

function ArchiveModal({
  phase,
  onClose,
  onSynced,
}: {
  phase: SyncPhase;
  onClose: () => void;
  onSynced: () => void;
}): React.JSX.Element {
  const existing = readSyncConfig();
  const [familyKey, setFamilyKey] = useState(existing.familyKey || presetFamilyKey());
  const [busy, setBusy] = useState(false);
  const status = phase === 'ok'
    ? '已经同步到家里的服务器'
    : phase === 'syncing'
      ? '正在同步'
      : phase === 'offline'
        ? '没网，下次连上会自动补传'
        : existing.enabled
          ? '已开启，打完一局会自己上传'
          : '还没开启';
  return (
    <div className='modal-backdrop'>
      <div className='modal-box'>
        <div className='modal-head'>
          <h2>角色与存档</h2>
          <button className='btn' onClick={onClose}>关闭</button>
        </div>
        <p className='hint'>飞行模式也能打。连上网之后，豆子和局数会补到家里的服务器，换平板也不会丢。</p>
        <label className='hint' htmlFor='family-key'>家庭口令</label>
        <input
          id='family-key'
          className='sync-input'
          value={familyKey}
          autoComplete='off'
          placeholder='家里人商量一个词'
          onChange={(event) => setFamilyKey(event.target.value)}
        />
        <p className='hint'>{status}</p>
        {existing.enabled ? (
          <button
            className='btn'
            onClick={() => {
              writeSyncConfig({ enabled: false, familyKey: familyKey.trim(), baseUrl: existing.baseUrl });
              onSynced();
            }}
          >
            先关闭云同步
          </button>
        ) : (
          <button
            className='btn primary'
            disabled={busy || familyKey.trim().length === 0}
            onClick={() => {
              setBusy(true);
              writeSyncConfig({ enabled: true, familyKey: familyKey.trim(), baseUrl: existing.baseUrl || '' });
              void syncOnLaunch().then(() => {
                setBusy(false);
                onSynced();
              });
            }}
          >
            开启家庭云同步
          </button>
        )}
      </div>
    </div>
  );
}

function persistProfile(next: PlayerProfile, onProfile: (profile: PlayerProfile) => void): void {
  void saveProfileAsync(next).then(() => onProfile(loadProfile()));
}

function DailyRow({
  profile,
  onProfile,
  onNote,
}: {
  profile: PlayerProfile;
  onProfile: (profile: PlayerProfile) => void;
  onNote: (note: string) => void;
}): React.JSX.Element {
  const daily = rollDaily(profile.dailyState, todayKey());
  const pending = pendingDailyRewards(daily);
  const relief = canTakeRelief(profile.beans, daily);
  return (
    <div className='daily-row'>
      {dailyCapsules(daily).map((item) => (
        <span className={`daily-pill${item.done ? ' done' : ''}`} key={item.label}>
          今日{item.label}
        </span>
      ))}
      {pending.length > 0 ? (
        <button
          type='button'
          className='btn'
          onClick={() => {
            const claimed = claimDailyRewards(daily);
            const beans = profile.beans + claimed.rewards.reduce((sum, item) => sum + item.reward, 0);
            const gained = claimed.rewards.reduce((sum, item) => sum + item.reward, 0);
            onNote(`茶馆红包 +${gained} 豆，已经放进豆子里`);
            persistProfile({ ...profile, beans, dailyState: claimed.state }, onProfile);
          }}
        >
          领茶馆红包
        </button>
      ) : null}
      {relief ? (
        <button
          type='button'
          className='btn'
          onClick={() => {
            const taken = takeRelief(profile.beans, daily);
            if (!taken) return;
            onNote(`救济豆 +${RELIEF_BEANS}，今天还能接着打`);
            persistProfile({ ...profile, beans: taken.beans, dailyState: taken.state }, onProfile);
          }}
        >
          领救济豆 +{RELIEF_BEANS}
        </button>
      ) : null}
    </div>
  );
}

function CosmeticsModal({
  profile,
  onClose,
  onProfile,
}: {
  profile: PlayerProfile;
  onClose: () => void;
  onProfile: (profile: PlayerProfile) => void;
}): React.JSX.Element {
  const apply = (next: PlayerProfile): void => {
    document.documentElement.dataset.theme = themeById(next.cosmetics.table).id;
    persistProfile(next, onProfile);
  };
  return (
    <div className='modal-backdrop'>
      <div className='modal-box'>
        <div className='modal-head'>
          <h2>茶馆装扮</h2>
          <button className='btn' onClick={onClose}>关闭</button>
        </div>
        <p className='hint'>现在有 {profile.beans} 豆。换上的桌布，下一局就能看见。</p>
        <div className='stats-section'>
          <h3>桌布</h3>
          <div className='cosmetic-grid'>
            {TABLE_THEMES.map((item) => (
              <CosmeticCard
                key={item.id}
                name={item.name}
                price={item.price}
                preview={(
                  <div className='theme-preview-box'>
                    <ThemeArtwork themeId={item.id} variant='card' />
                  </div>
                )}
                owned={profile.cosmetics.owned.includes(item.id)}
                equipped={profile.cosmetics.table === item.id}
                beans={profile.beans}
                onBuy={() => {
                  const bought = buyCosmetic(profile.cosmetics, profile.beans, item.id);
                  if (!('state' in bought)) return;
                  apply({ ...profile, beans: bought.beans, cosmetics: bought.state });
                }}
                onEquip={() => {
                  const cosmetics = equipCosmetic(profile.cosmetics, item.id);
                  if (!cosmetics) return;
                  apply({ ...profile, cosmetics });
                }}
              />
            ))}
          </div>
        </div>
        <div className='stats-section'>
          <h3>头像框</h3>
          <div className='cosmetic-grid'>
            {AVATAR_FRAMES.map((item) => (
              <CosmeticCard
                key={item.id}
                name={item.name}
                price={item.price}
                preview={
                  <span className='frame-preview' style={{ borderColor: item.color }}>
                    {avatarGlyph(profile.avatar)}
                  </span>
                }
                owned={profile.cosmetics.owned.includes(item.id)}
                equipped={profile.cosmetics.frame === item.id}
                beans={profile.beans}
                onBuy={() => {
                  const bought = buyCosmetic(profile.cosmetics, profile.beans, item.id);
                  if (!('state' in bought)) return;
                  apply({ ...profile, beans: bought.beans, cosmetics: bought.state });
                }}
                onEquip={() => {
                  const cosmetics = equipCosmetic(profile.cosmetics, item.id);
                  if (!cosmetics) return;
                  apply({ ...profile, cosmetics });
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function CosmeticCard(props: {
  name: string;
  price: number;
  preview: React.ReactNode;
  owned: boolean;
  equipped: boolean;
  beans: number;
  onBuy: () => void;
  onEquip: () => void;
}): React.JSX.Element {
  return (
    <div className={`cosmetic-card${props.equipped ? ' on' : ''}`}>
      <span className='name'>{props.name}</span>
      {props.preview}
      {props.equipped ? <span className='hint'>使用中</span> : null}
      {props.owned && !props.equipped ? (
        <button className='btn compact' onClick={props.onEquip}>换上</button>
      ) : null}
      {!props.owned ? (
        <button className='btn compact' disabled={props.beans < props.price} onClick={props.onBuy}>
          {props.beans < props.price ? `还差 ${props.price - props.beans} 豆` : `解锁 ${props.price} 豆`}
        </button>
      ) : null}
    </div>
  );
}

function GrowthTrack({ ratio }: { ratio: number }): React.JSX.Element {
  const width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
  return (
    <div className='growth-track'>
      <div className='growth-fill' style={{ width }} />
    </div>
  );
}

function MenuGrowth({ xp }: { xp: number }): React.JSX.Element {
  const progress = growthProgress(xp);
  return (
    <div className='growth-card'>
      <div className='growth-title'>{levelLabel(progress)}</div>
      <GrowthTrack ratio={progress.progressRatio} />
      <p className='growth-note'>{growthCaption(progress)}</p>
    </div>
  );
}

function RoundGrowthView({ growth }: { growth: RoundGrowth }): React.JSX.Element {
  const { breakdown } = growth;
  const { before, after, leveledUp, items, total } = breakdown;
  const [view, setView] = useState<GrowthProgress>(leveledUp ? before : after);
  const [ratio, setRatio] = useState(before.progressRatio);

  useEffect(() => {
    const reduce =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setView(leveledUp && !reduce ? before : after);
    setRatio(before.progressRatio);
    if (reduce) {
      setView(after);
      setRatio(after.progressRatio);
      return undefined;
    }
    const frame = window.requestAnimationFrame(() => {
      setRatio(leveledUp ? 1 : after.progressRatio);
    });
    if (!leveledUp) return () => window.cancelAnimationFrame(frame);
    const timer = window.setTimeout(() => {
      setView(after);
      setRatio(0);
      window.requestAnimationFrame(() => setRatio(after.progressRatio));
    }, 760);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [after, before, leveledUp]);

  return (
    <div className='round-growth'>
      <div className='growth-title'>本局成长 · +{total} 经验</div>
      <p className='growth-items'>{items.map((item) => `${item.label} +${item.xp}`).join(' · ')}</p>
      <div className='growth-title'>{levelLabel(view)}</div>
      <GrowthTrack ratio={ratio} />
      <p className='growth-note'>{growthCaption(view)}</p>
      {growth.fanRecord !== null || growth.winRecord !== null ? (
        <div className='record-row'>
          {growth.fanRecord !== null ? <span className='record-badge'>新纪录！历史最高 {growth.fanRecord} 番</span> : null}
          {growth.winRecord !== null ? (
            <span className='record-badge'>新纪录！单局最多赢 {growth.winRecord} 豆</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
