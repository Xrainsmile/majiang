import { describe, expect, it } from 'vitest';
import { VOICE_CLIPS, clipById, fanClipId, liveClipByText, pickFanClip, tileClip } from '../src/audio/catalog';

describe('语音样本对照', () => {
  it('现播 32 条：27 张牌名 + 碰 / 刮风 / 下雨 / 自摸 / 胡了，全部来自音效包', () => {
    const live = VOICE_CLIPS.filter((c) => c.mode === 'live');
    expect(live).toHaveLength(32);
    expect(live.every((c) => c.source === 'pack')).toBe(true);
    expect(live.map((c) => c.text)).toEqual(
      expect.arrayContaining(['一万', '九条', '九筒', '碰', '刮风', '下雨', '自摸', '胡了']),
    );
    expect(new Set(VOICE_CLIPS.map((c) => c.file)).size).toBe(VOICE_CLIPS.length);
  });

  it('牌名按花色下标对齐，「二」不读「两」', () => {
    expect(tileClip(['wan', 'tiao', 'tong'], 0)?.file).toBe('01_pai/wan_1.mp3');
    expect(tileClip(['wan', 'tiao', 'tong'], 1)?.text).toBe('二万');
    expect(tileClip(['tiao', 'tong'], 0)?.text).toBe('一条');
    expect(tileClip(['tiao', 'tong'], 9)?.file).toBe('01_pai/tong_1.mp3');
    expect(tileClip(['tiao', 'tong'], 17)?.text).toBe('九筒');
  });

  it('查大叫单独占位，不借用「查叫」', () => {
    const clip = clipById('chadajiao');
    expect(clip?.text).toBe('查大叫');
    expect(clip?.file).toBe('04_jiesuan/chadajiao.mp3');
    expect(clip?.mode).toBe('ready');
    expect(clip?.source).toBe('pack');
    expect(VOICE_CLIPS.some((c) => c.text === '查叫' || c.file.includes('chajiao'))).toBe(false);
    expect(liveClipByText('查花猪')).toBeUndefined();
  });

  it('番型用引擎用词：暗七对、带幺九、对对胡不串到七对 / 幺九', () => {
    expect(fanClipId('暗七对')).toBe('anqidui');
    expect(fanClipId('七对')).toBeNull();
    expect(fanClipId('龙七对')).toBeNull();
    expect(fanClipId('带幺九')).toBe('daiyaojiu');
    expect(fanClipId('幺九')).toBeNull();
    expect(fanClipId('对对胡')).toBe('duiduihu');
    expect(fanClipId('根×2')).toBe('gen');
    expect(clipById('anqidui')?.file).toBe('03_hu/anqidui.mp3');
    expect(clipById('pinghu')?.source).toBe('pack');
    expect(clipById('gen')?.source).toBe('pack');
  });

  it('补播取得分最高的一条，自摸不重复报', () => {
    expect(
      pickFanClip(
        [
          { name: '清一色', fan: 2 },
          { name: '杠上开花', fan: 1 },
          { name: '自摸', fan: 1 },
        ],
        '自摸',
      )?.id,
    ).toBe('qingyise');
    expect(
      pickFanClip([
        { name: '天胡', fan: 5 },
        { name: '清一色', fan: 2 },
      ])?.id,
    ).toBe('tianhu');
    expect(pickFanClip([{ name: '平胡', fan: 0 }])?.text).toBe('平胡');
    expect(pickFanClip([{ name: '根×3', fan: 3 }])?.id).toBe('gen');
  });

  it('49 条都能对上已交付音效包，查叫、七对、幺九不接入', () => {
    expect(VOICE_CLIPS.filter((c) => c.source === 'record')).toHaveLength(0);
    expect(VOICE_CLIPS).toHaveLength(49);
    expect(VOICE_CLIPS.filter((c) => c.mode === 'ready').map((c) => c.text).sort()).toEqual(
      ['暗七对', '带幺九', '对对胡', '根', '天胡', '地胡', '查大叫', '将对', '杠上开花', '杠上炮', '海底捞月', '查花猪', '清一色', '平胡', '抢杠胡', '金钩钓', '退税'].sort(),
    );
  });
});
