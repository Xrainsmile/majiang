import { useEffect, useState } from 'react';
import type { Game } from '../engine/game';
import type { AILevel } from '../ai/levels';
import { kindOfInstance, tileLabel, type SuitName } from '../engine/tiles';
import { reviewGame, stepsFromReplay, type ReviewItem } from '../ai/review';
import { replayMatch, type MatchRecord } from '../storage/db';

export interface ReviewModalProps {
  /** 直接复盘刚结束的本局；与 record 二选一 */
  game?: Game;
  /** 本局 AI 难度（仅用于摘要展示） */
  level?: AILevel;
  /** 历史牌谱复盘：按种子 + 动作序列重放 */
  record?: MatchRecord;
  onClose: () => void;
}

const LEVEL_LABEL: Readonly<Record<AILevel, string>> = { easy: '入门', medium: '进阶', master: '大师' };

/** 非出牌动作的中文名（推荐动作偶尔是杠 / 胡 / 过） */
const ACTION_LABEL: Readonly<Record<string, string>> = {
  swap: '换三张',
  dingque: '定缺',
  zimo: '自摸',
  an_gang: '暗杠',
  bu_gang: '补杠',
  pong: '碰',
  ming_gang: '明杠',
  ron: '胡',
  pass: '过',
};

interface ReviewResult {
  readonly modeName: string;
  readonly levelLabel: string;
  readonly delta: number;
  readonly analyzed: number;
  readonly suits: readonly SuitName[];
  readonly items: readonly ReviewItem[];
}

type Phase = 'loading' | 'ready' | 'error';

function actionName(suits: readonly SuitName[], action: ReviewItem['action'] | ReviewItem['best']): string {
  if (action.type === 'discard') return tileLabel(suits, kindOfInstance(action.tile));
  return ACTION_LABEL[action.type] ?? '其他动作';
}

function signed(v: number): string {
  return v > 0 ? `+${v}` : String(v);
}

/** 局后复盘弹窗：先出加载态，再异步跑大师 AI 逐手评估 */
export function ReviewModal(props: ReviewModalProps): React.JSX.Element {
  const { game, level, record, onClose } = props;
  const [phase, setPhase] = useState<Phase>('loading');
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    // 延后一帧再计算：保证「分析中…」先渲染出来，关闭时直接取消
    const timer = setTimeout(() => {
      try {
        if (!game && !record) throw new Error('缺少可复盘的牌谱数据');
        const g = game ?? replayMatch(record!);
        const steps = stepsFromReplay(g, 0);
        const items = reviewGame(steps, 40, { timeBudgetMs: 60, rollouts: 48, depth: 10, seed: g.seed });
        if (cancelled) return;
        setResult({
          modeName: g.cfg.name,
          levelLabel: LEVEL_LABEL[level ?? record?.level ?? 'medium'],
          delta: g.ledger.balance[0] ?? 0,
          analyzed: steps.length,
          suits: g.cfg.suits,
          items,
        });
        setPhase('ready');
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setPhase('error');
      }
    }, 20);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [game, level, record]);

  return (
    <div className='modal-backdrop'>
      <div className='modal-box review-modal'>
        <div className='modal-head'>
          <h2>局后复盘</h2>
          <button className='btn' onClick={onClose}>
            关闭
          </button>
        </div>

        {phase === 'loading' ? <div className='review-loading'>大师 AI 复盘分析中…</div> : null}

        {phase === 'error' ? <p className='hint'>复盘失败：{error}</p> : null}

        {phase === 'ready' && result ? (
          <>
            <div className='review-summary'>
              <span>模式：{result.modeName}</span>
              <span>难度：{result.levelLabel}</span>
              <span className={result.delta >= 0 ? 'pos' : 'neg'}>本局盈亏：{signed(result.delta)}</span>
              <span>共看了 {result.analyzed} 手出牌</span>
              <span>有 {result.items.length} 手可以下得更好</span>
            </div>

            {result.items.length === 0 ? (
              <p className='review-ok'>本局出牌与大师思路基本一致，未发现明显失误。</p>
            ) : (
              <>
              <p className='hint review-key'>按出牌先后排列。红字只说这手差在哪：听牌更慢、好牌更少，或更容易点炮。</p>
              {result.items.map((item, idx) => {
                const played = item.action.type === 'discard' ? item.action.tile : null;
                return (
                  <div className='review-card' key={item.stepIndex ?? idx}>
                    <div className='head'>
                      <span className='step'>第 {item.stepIndex ?? idx + 1} 手</span>
                      <span className='vs'>
                        你打了 <b>{actionName(result.suits, item.action)}</b>，大师会打{' '}
                        <b>{actionName(result.suits, item.best)}</b>
                      </span>
                      <span className='verdict'>{item.verdict}</span>
                    </div>
                    <p className='note'>{item.note}</p>
                    {item.hand && item.hand.length > 0 ? (
                      <div className='hand-wrap'>
                        <span className='hint'>当时手牌（高亮为实际打出）</span>
                        <div className='hand-chips'>
                          {item.hand.map((inst) => (
                            <span key={inst} className={`chip-tile${inst === played ? ' played' : ''}`}>
                              {tileLabel(result.suits, kindOfInstance(inst))}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              </>
            )}
          </>
        ) : null}

        <div className='modal-foot'>
          <button className='btn primary' onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
