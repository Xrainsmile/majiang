/**
 * 骰子动画组件 — 3D 骰子 + 结果展示
 */
import React, { useState, useEffect } from 'react';
import { DiceResult } from '../core/types';

// ===== 3D骰子面：用圆点绘制 =====
function DiceFace3D({ value }: { value: number }) {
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
  const faceRotation: Record<number, string> = {
    1: 'rotateX(0deg) rotateY(0deg)',
    2: 'rotateX(0deg) rotateY(-90deg)',
    3: 'rotateX(90deg) rotateY(0deg)',
    4: 'rotateX(-90deg) rotateY(0deg)',
    5: 'rotateX(0deg) rotateY(90deg)',
    6: 'rotateX(180deg) rotateY(0deg)',
  };

  const finalTransform = rolling ? '' : faceRotation[targetValue];

  return (
    <div className="dice3d-scene" style={{ animationDelay: `${delay}s` }}>
      <div
        className={`dice3d-cube ${rolling ? 'dice3d-rolling' : 'dice3d-stopped'}`}
        style={!rolling ? { transform: finalTransform } : undefined}
      >
        <div className="dice3d-face dice3d-face-1"><DiceFace3D value={1} /></div>
        <div className="dice3d-face dice3d-face-2"><DiceFace3D value={2} /></div>
        <div className="dice3d-face dice3d-face-3"><DiceFace3D value={3} /></div>
        <div className="dice3d-face dice3d-face-4"><DiceFace3D value={4} /></div>
        <div className="dice3d-face dice3d-face-5"><DiceFace3D value={5} /></div>
        <div className="dice3d-face dice3d-face-6"><DiceFace3D value={6} /></div>
      </div>
      <div className={`dice3d-shadow ${rolling ? 'dice3d-shadow-rolling' : 'dice3d-shadow-stopped'}`} />
    </div>
  );
}

// ===== 骰子动画主组件 =====
export function DiceAnimation({ diceResult, onConfirm }: {
  diceResult: DiceResult;
  onConfirm: () => void;
}) {
  const [rolling, setRolling] = useState(true);
  const [showResult, setShowResult] = useState(false);

  useEffect(() => {
    const rollTimer = setTimeout(() => {
      setRolling(false);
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
