import { describe, expect, it } from 'vitest';
import {
  TABLE_THEMES,
  buyCosmetic,
  defaultCosmetics,
  equipCosmetic,
  normalizeCosmetics,
} from '../src/player/cosmetics';
import {
  canonicalThemeId,
  drawThemeFeltArt,
  inkColor,
  motifByName,
  parseSvgPath,
  themeArtMotifIds,
  themeIdFromTableBg,
  themeScene,
  themeWoodFrame,
  type ThemeArtCanvas,
} from '../src/player/themeArt';

describe('茶馆装扮', () => {
  it('四套桌布价格和主色按档位固定，默认免费', () => {
    expect(TABLE_THEMES.map((item) => [item.name, item.price, item.tableBg])).toEqual([
      ['经典墨绿', 0, '#0f3d2e'],
      ['竹影青瓷', 5_000, '#16424a'],
      ['红木茶馆', 15_000, '#4a251c'],
      ['新春鸿运', 30_000, '#6b1d24'],
    ]);
    expect(defaultCosmetics()).toMatchObject({ table: 'classic', frame: 'plain' });
  });

  it('豆子够才扣费并自动换上，不够或未拥有不能装备', () => {
    const bought = buyCosmetic(defaultCosmetics(), 5_000, 'celadon');
    expect(bought).toMatchObject({ beans: 0, state: { table: 'celadon' } });
    if (!('state' in bought)) return;
    expect(buyCosmetic(bought.state, 4_999, 'rosewood')).toEqual({ error: '豆子不够' });
    expect(equipCosmetic(bought.state, 'festival')).toBeNull();
    expect(equipCosmetic(bought.state, 'classic')?.table).toBe('classic');
  });

  it('旧档没有装扮时回到经典墨绿', () => {
    expect(normalizeCosmetics(undefined)).toMatchObject({ table: 'classic', frame: 'plain' });
    expect(normalizeCosmetics({ table: 'nope', frame: 'nope', owned: [] }).table).toBe('classic');
  });
});

function recordingCanvas(): ThemeArtCanvas & { strokes: number; fills: number; moves: number; curves: number } {
  const api = {
    strokes: 0,
    fills: 0,
    moves: 0,
    curves: 0,
    globalAlpha: 1,
    strokeStyle: '#000',
    fillStyle: '#000',
    lineWidth: 1,
    lineJoin: 'round' as CanvasLineJoin,
    lineCap: 'round' as CanvasLineCap,
    save(): void {},
    restore(): void {},
    translate(): void {},
    scale(): void {},
    beginPath(): void {},
    moveTo(): void {
      api.moves += 1;
    },
    lineTo(): void {},
    quadraticCurveTo(): void {
      api.curves += 1;
    },
    bezierCurveTo(): void {
      api.curves += 1;
    },
    closePath(): void {},
    fill(): void {
      api.fills += 1;
    },
    setLineDash(): void {},
    stroke(): void {
      api.strokes += 1;
    },
  };
  return api;
}

describe('茶馆线稿', () => {
  it('桌布色反推主题，显式 id 优先', () => {
    expect(themeIdFromTableBg('#16424a')).toBe('celadon');
    expect(themeIdFromTableBg('#4A251C')).toBe('rosewood');
    expect(themeIdFromTableBg('#6b1d24')).toBe('festival');
    expect(themeIdFromTableBg('#0f3d2e')).toBe('classic');
    expect(themeIdFromTableBg('#ffffff')).toBe('classic');
    expect(canonicalThemeId(undefined, '#6b1d24')).toBe('festival');
    expect(canonicalThemeId('celadon', '#0f3d2e')).toBe('celadon');
    expect(canonicalThemeId('nope', '#4a251c')).toBe('rosewood');
  });

  it('四套预览都用官方桌布色，并带上对应线稿', () => {
    expect(themeScene('classic', 'card').gradient).toEqual(['#0a2a20', '#0f3d2e', themeScene('classic', 'card').gradient[2]]);
    expect(themeScene('celadon', 'backdrop').gradient[1]).toBe('#16424a');
    expect(themeScene('rosewood', 'card').gradient[0]).toBe('#2a120e');
    expect(themeScene('festival', 'card').gradient[1]).toBe('#6b1d24');
    expect(themeArtMotifIds('classic', 'felt')).toEqual(expect.arrayContaining(['fret']));
    expect(themeArtMotifIds('celadon', 'card')).toEqual(expect.arrayContaining(['bamboo', 'bridge']));
    expect(themeArtMotifIds('celadon', 'felt')).toEqual(expect.arrayContaining(['bamboo', 'bridge']));
    expect(themeArtMotifIds('rosewood', 'card')).toEqual(expect.arrayContaining(['teahouse', 'lattice', 'teapot']));
    expect(themeArtMotifIds('festival', 'card')).toEqual(expect.arrayContaining(['lantern', 'firecracker', 'cloud']));
    expect(themeArtMotifIds('festival', 'felt')).toEqual(expect.arrayContaining(['lantern', 'firecracker']));
    expect(inkColor('rosewood', 'vermilion')).toBe('#e05a47');
    expect(motifByName('teahouse').strokes.some((item) => item.ink === 'vermilion')).toBe(true);
    expect(motifByName('teahouse').strokes.some((item) => item.ink === 'gold')).toBe(true);
    expect(themeWoodFrame('classic').outerTop).toBe('#4a2f1c');
    expect(themeWoodFrame('rosewood').outerTop).not.toBe(themeWoodFrame('classic').outerTop);
  });

  it('路径能解析成画布指令，四套绒面都会落笔', () => {
    expect(parseSvgPath('M 0 0 H 10 V 10 Z')).toEqual([
      { op: 'M', n: [0, 0] },
      { op: 'L', n: [10, 0] },
      { op: 'L', n: [10, 10] },
      { op: 'Z', n: [] },
    ]);
    expect(parseSvgPath('M 10 10 l 5 0 c 1 2 3 4 5 6')).toEqual([
      { op: 'M', n: [10, 10] },
      { op: 'L', n: [15, 10] },
      { op: 'C', n: [16, 12, 18, 14, 20, 16] },
    ]);
    for (const id of ['classic', 'celadon', 'rosewood', 'festival']) {
      const ctx = recordingCanvas();
      drawThemeFeltArt(ctx, id, 0, 0, 1024, 768);
      expect(ctx.moves).toBeGreaterThan(8);
      expect(ctx.strokes).toBeGreaterThan(6);
      expect(ctx.fills).toBeGreaterThan(0);
      for (const name of themeArtMotifIds(id, 'card')) {
        expect(motifByName(name).strokes.every((item) => item.d.includes('M'))).toBe(true);
      }
    }
    const celadon = recordingCanvas();
    drawThemeFeltArt(celadon, 'celadon', 20, 20, 800, 500);
    expect(celadon.curves).toBeGreaterThan(4);
  });

  it('四套场景是完整小景，罩染和线稿都能解析', () => {
    expect(themeScene('classic', 'card')).toMatchObject({ w: 360, h: 128 });
    expect(themeScene('celadon', 'backdrop')).toMatchObject({ w: 1440, h: 900 });
    const allowed = new Set(['M', 'L', 'C', 'Q', 'Z']);
    for (const id of ['classic', 'celadon', 'rosewood', 'festival'] as const) {
      for (const variant of ['card', 'backdrop', 'felt'] as const) {
        const names = themeArtMotifIds(id, variant);
        expect(names.length).toBeGreaterThan(0);
        let fills = 0;
        let strokes = 0;
        for (const name of names) {
          const motif = motifByName(name);
          expect(motif.w).toBeGreaterThan(0);
          expect(motif.h).toBeGreaterThan(0);
          expect(motif.strokes.length).toBeGreaterThan(0);
          for (const line of motif.strokes) {
            expect(line.d.includes('M')).toBe(true);
            const cmds = parseSvgPath(line.d);
            expect(cmds.length).toBeGreaterThan(0);
            expect(cmds.every((cmd) => allowed.has(cmd.op))).toBe(true);
            if (line.fill && line.stroke !== 'none') expect(line.d.length).toBeGreaterThan(1);
            if (line.fill) fills += 1;
            if (line.stroke !== 'none' && line.width > 0) strokes += 1;
          }
        }
        expect(fills).toBeGreaterThan(0);
        expect(strokes).toBeGreaterThan(0);
      }
    }
    expect(motifByName('bamboo').strokes.some((item) => item.fill === 'jade')).toBe(true);
    expect(motifByName('bridge').strokes.some((item) => (item.dash?.length ?? 0) > 0)).toBe(true);
    expect(motifByName('lantern').strokes.some((item) => item.fill === 'festive')).toBe(true);
    expect(motifByName('cloud').strokes.some((item) => item.fill === 'gold')).toBe(true);
  });
});