import { useEffect, useRef, useState } from 'react';
import type { AILevel } from '../ai/levels';
import { ACHIEVEMENTS, earnedAchievementIds } from '../player/achievements';
import { RELIEF_BEANS, canTakeRelief, rollDaily, takeRelief, todayKey } from '../player/daily';
import { assessIdentity, identityTitle } from '../player/identity';
import {
  clearMatches,
  getStats,
  listMatches,
  loadOrCreatePlayerId,
  loadProfileAsync,
  saveProfileAsync,
  shortPlayerId,
  type MatchRecord,
  type ModeStats,
  type OverallStats,
  type Profile,
} from '../storage/db';

export interface StatsModalProps {
  onClose: () => void;
  /** 点击某一局的「复盘」 */
  onReview: (record: MatchRecord) => void;
  /** 虚拟豆变动后通知外部刷新 */
  onProfileChange?: () => void;
}

const LEVEL_LABEL: Readonly<Record<AILevel, string>> = { easy: '入门', medium: '进阶', master: '大师' };

const MODE_ROWS: readonly { id: 'sichuan108' | 'sichuan72'; name: string }[] = [
  { id: 'sichuan72', name: '隆昌麻将' },
  { id: 'sichuan108', name: '成都麻将' },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** MM-DD HH:mm */
function formatTime(ts: number): string {
  const d = new Date(ts);
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function signed(v: number): string {
  return v > 0 ? `+${v}` : String(v);
}

function percent(v: number | undefined): string {
  return `${((v ?? 0) * 100).toFixed(1)}%`;
}

/** 战绩与牌谱面板：汇总卡片 + 分模式统计 + 最近 30 局牌谱 */
export function StatsModal(props: StatsModalProps): React.JSX.Element {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stats, setStats] = useState<OverallStats | null>(null);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [catalog, setCatalog] = useState<MatchRecord[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [shortId, setShortId] = useState('------');
  const [identity, setIdentity] = useState(() => assessIdentity([]));
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    alive.current = true;
    void (async () => {
      try {
        const [s, all, p, player] = await Promise.all([
          getStats(),
          listMatches(),
          loadProfileAsync(),
          loadOrCreatePlayerId(),
        ]);
        if (!alive.current) return;
        setStats(s);
        setCatalog(all);
        setMatches(all.slice(0, 30));
        setProfile(p);
        setShortId(shortPlayerId(player.id));
        setIdentity(assessIdentity(all));
        setError('');
      } catch (e) {
        if (!alive.current) return;
        setError(e instanceof Error ? e.message : String(e));
        setIdentity(assessIdentity([]));
      } finally {
        if (alive.current) setLoading(false);
      }
    })();
    return () => {
      alive.current = false;
      if (confirmTimer.current !== null) {
        clearTimeout(confirmTimer.current);
        confirmTimer.current = null;
      }
    };
  }, []);

  const handleRelief = (): void => {
    if (!profile) return;
    const daily = rollDaily(profile.dailyState, todayKey());
    const taken = takeRelief(profile.beans, daily);
    if (!taken) return;
    const next: Profile = { ...profile, beans: taken.beans, dailyState: taken.state };
    setProfile(next);
    void saveProfileAsync(next);
    props.onProfileChange?.();
  };

  /** 清空记录：第一次点击进入确认态，第二次点击才真正清空（不用 window.confirm） */
  const handleClear = (): void => {
    if (confirmTimer.current !== null) {
      clearTimeout(confirmTimer.current);
      confirmTimer.current = null;
    }
    if (!confirmClear) {
      setConfirmClear(true);
      confirmTimer.current = setTimeout(() => {
        confirmTimer.current = null;
        setConfirmClear(false);
      }, 4000);
      return;
    }
    setConfirmClear(false);
    setBusy(true);
    void (async () => {
      try {
        await clearMatches();
        const s = await getStats();
        if (!alive.current) return;
        setCatalog([]);
        setMatches([]);
        setIdentity(assessIdentity([]));
        setStats(s);
        setError('');
      } catch (e) {
        if (alive.current) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (alive.current) setBusy(false);
      }
    })();
  };

  const lifetime = profile?.lifetime;
  const totalGames = lifetime?.games ?? profile?.games ?? 0;
  const totalWins = lifetime?.wins ?? profile?.wins ?? 0;
  const winRate = totalGames > 0 ? totalWins / totalGames : 0;
  const totalDelta = lifetime?.totalDelta ?? 0;

  return (
    <div className='modal-backdrop'>
      <div className='modal-box stats-modal'>
        <div className='modal-head'>
          <h2>战绩与牌谱</h2>
          <button className='btn' onClick={props.onClose}>
            关闭
          </button>
        </div>

        {loading ? <div className='review-loading'>正在读取本机战绩…</div> : null}
        {error ? <p className='hint'>读取失败：{error}</p> : null}

        <div className='stats-section'>
          <h3>{identityTitle(shortId, identity)}</h3>
          <p className='hint'>{identity.rankLine}</p>
          {identity.tips.map((tip) => (
            <p className='hint' key={tip}>
              {tip}
            </p>
          ))}
        </div>

        <div className='stats-grid'>
          <div className='stat-card'>
            <span className='label'>虚拟豆</span>
            <span className='value'>{profile?.beans ?? 0}</span>
            {profile && profile.beans <= 0 ? (
              canTakeRelief(profile.beans, rollDaily(profile.dailyState, todayKey())) ? (
                <button className='btn compact' onClick={handleRelief}>
                  领救济豆 +{RELIEF_BEANS}
                </button>
              ) : (
                <span className='hint'>今天的救济豆领过了</span>
              )
            ) : null}
          </div>
          <div className='stat-card'>
            <span className='label'>总对局数</span>
            <span className='value'>{totalGames}</span>
          </div>
          <div className='stat-card'>
            <span className='label'>总胡牌率</span>
            <span className='value'>{percent(winRate)}</span>
          </div>
          <div className='stat-card'>
            <span className='label'>累计盈亏</span>
            <span className={`value ${totalDelta >= 0 ? 'pos' : 'neg'}`}>{signed(totalDelta)}</span>
          </div>
        </div>

        <div className='stats-section'>
          <h3>高光图鉴</h3>
          <div className='album-grid'>
            {ACHIEVEMENTS.map((item) => {
              const lit = profile?.unlockedAchievements[item.id] !== undefined;
              const earned = profile
                ? earnedAchievementIds({
                    games: profile.lifetime.games,
                    zimoCount: profile.lifetime.zimoCount,
                    bestWinStreak: profile.lifetime.bestWinStreak,
                    maxFan: profile.lifetime.maxFan,
                    fanCounts: profile.lifetime.fanCounts,
                    matches: catalog.map((match) => ({
                      level: match.level,
                      won: match.won,
                      fan: match.fan,
                      fanItems: match.fanItems,
                    })),
                  }).includes(item.id)
                : false;
              return (
                <div className={`album-card${lit || earned ? ' on' : ''}`} key={item.id}>
                  <span className='name'>{item.name}</span>
                  <span className='hint'>
                    {lit ? `已点亮 · ${item.reward} 豆` : earned ? '已达成，打完一局就发奖励' : `${item.hint} · ${item.reward} 豆`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className='stats-section'>
          <h3>最近各玩法</h3>
          <table className='stats-table'>
            <thead>
              <tr>
                <th>模式</th>
                <th>局数</th>
                <th>胡牌率</th>
                <th>场均得分</th>
                <th>自摸数</th>
                <th>最高番</th>
              </tr>
            </thead>
            <tbody>
              {MODE_ROWS.map((row) => {
                const s: ModeStats | undefined = stats?.byMode[row.id];
                return (
                  <tr key={row.id}>
                    <td>{row.name}</td>
                    <td>{s?.games ?? 0}</td>
                    <td>{percent(s?.winRate)}</td>
                    <td className={(s?.avgDelta ?? 0) >= 0 ? 'pos' : 'neg'}>{signed(Math.round(s?.avgDelta ?? 0))}</td>
                    <td>{s?.zimoCount ?? 0}</td>
                    <td>{s?.maxFan ?? 0}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className='stats-section'>
          <h3>最近 {matches.length} 局牌谱</h3>
          {matches.length === 0 ? (
            <p className='empty-state'>暂无对局记录，完成一局后即可在此查看战绩并复盘牌谱。</p>
          ) : (
            <div className='history-list'>
              {matches.map((m) => (
                <div className='history-row' key={m.id}>
                  <span className='time'>{formatTime(m.timestamp)}</span>
                  <span className='mode-tag'>{m.modeId === 'sichuan108' ? '108张' : '72张'}</span>
                  <span className='level-tag'>{LEVEL_LABEL[m.level]}</span>
                  <span className='detail'>
                    <span className={m.delta >= 0 ? 'pos' : 'neg'}>{signed(m.delta)}</span>
                    <span className='fan'>{m.fanItems.length > 0 ? m.fanItems.join('、') : '未胡牌'}</span>
                  </span>
                  <button className='btn compact' onClick={() => props.onReview(m)}>
                    复盘
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className='modal-foot'>
          <button className={`btn ${confirmClear ? 'danger' : ''}`} disabled={busy || matches.length === 0} onClick={handleClear}>
            {confirmClear ? '再点一次确认清空' : '清空记录'}
          </button>
          <button className='btn primary' onClick={props.onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
