import { describe, expect, it } from 'vitest';
import { assignSeatVoices, parseVoiceManifest, RANDOM_VOICE_IDS } from '../src/audio/packs';

describe('开局语音分配', () => {
  it('清单同时接受多套和旧的单套写法', () => {
    expect(
      parseVoiceManifest({
        voices: [
          { id: '军儿', files: ['01_pai/wan_1.mp3', 1] },
          { id: '', files: ['01_pai/wan_1.mp3'] },
          { id: 'jacky', files: [] },
          'bad',
        ],
      }),
    ).toEqual([
      { id: '军儿', files: ['01_pai/wan_1.mp3'] },
      { id: 'jacky', files: [] },
    ]);
    expect(parseVoiceManifest({ voice: '王老菊', files: ['02_dongzuo/peng.mp3'] })).toEqual([
      { id: '王老菊', files: ['02_dongzuo/peng.mp3'] },
    ]);
    expect(parseVoiceManifest(null)).toEqual([]);
  });

  it('自己固定橘鸦，对手随机 5 选 3，已下线音色不进桌', () => {
    expect(RANDOM_VOICE_IDS).toHaveLength(5);
    const packs = [
      { id: 'juya', files: ['01_pai/wan_1.mp3'] },
      { id: '安陵容', files: ['01_pai/wan_1.mp3'] },
      ...RANDOM_VOICE_IDS.map((id) => ({ id, files: ['01_pai/wan_1.mp3'] })),
      { id: '四爷', files: ['01_pai/wan_1.mp3'] },
      { id: 'jacky', files: ['01_pai/wan_1.mp3'] },
    ];
    const leftOut = new Set<string>();
    for (let n = 0; n < 400; n += 1) {
      const seats = assignSeatVoices(packs, 'random');
      const ids = seats.map((pack) => pack?.id ?? '');
      expect(ids).toHaveLength(4);
      expect(ids[0]).toBe('juya');
      expect(new Set(ids).size).toBe(4);
      expect(ids.includes('四爷')).toBe(false);
      expect(ids).not.toContain('安陵容');
      expect(ids.includes('jacky')).toBe(false);
      const missing = RANDOM_VOICE_IDS.filter((id) => !ids.includes(id));
      expect(missing).toHaveLength(RANDOM_VOICE_IDS.length - 3);
      for (const id of missing) leftOut.add(id);
    }
    expect([...leftOut].sort()).toEqual([...RANDOM_VOICE_IDS].sort());
  });

  it('固定模式四家都是橘鸦；缺少文件时不改派其他音色', () => {
    const packs = ['juya', ...RANDOM_VOICE_IDS].map((id) => ({ id, files: ['01_pai/wan_1.mp3'] }));
    expect(assignSeatVoices(packs, 'default', () => 0.99).map((pack) => pack?.id)).toEqual(['juya', 'juya', 'juya', 'juya']);
    expect(assignSeatVoices([{ id: '军儿', files: ['01_pai/wan_1.mp3'] }], 'default').every((pack) => pack === null)).toBe(true);
  });
});
