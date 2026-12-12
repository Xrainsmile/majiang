import { describe, expect, it } from 'vitest';
import { clearMatches, loadOrCreatePlayerId, pickPlayerId, PLAYER_STORAGE_KEY, shortPlayerId, type PlayerId } from '../src/storage/db';

function installLocalStorage(): Storage {
  const map = new Map<string, string>();
  const store = {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
  } as Storage;
  Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true });
  return store;
}

describe('玩家编号', () => {
  it('末 6 位大写', () => {
    expect(shortPlayerId('aaaaaaaa-bbbb-cccc-dddd-eeeeffff0011')).toBe('FF0011');
  });

  it('两份编号冲突时留更早的，时间相同留 localStorage', () => {
    const older: PlayerId = { id: 'older', createdAt: 1 };
    const newer: PlayerId = { id: 'newer', createdAt: 2 };
    const boom = (): PlayerId => {
      throw new Error('不应新生成');
    };
    expect(pickPlayerId(newer, older, boom)).toEqual(older);
    expect(pickPlayerId(older, newer, boom)).toEqual(older);
    expect(pickPlayerId({ id: 'meta', createdAt: 5 }, { id: 'local', createdAt: 5 }, boom)).toEqual({
      id: 'local',
      createdAt: 5,
    });
    expect(pickPlayerId(null, older, boom)).toEqual(older);
    expect(pickPlayerId(null, null, () => ({ id: 'fresh', createdAt: 9 }))).toEqual({ id: 'fresh', createdAt: 9 });
  });

  it('重复读取是同一个编号，清空牌谱不换编号', async () => {
    installLocalStorage();
    const first = await loadOrCreatePlayerId();
    const second = await loadOrCreatePlayerId();
    expect(second).toEqual(first);
    await clearMatches();
    expect(await loadOrCreatePlayerId()).toEqual(first);
  });

  it('已存编号更早时覆盖较新的另一份', async () => {
    installLocalStorage();
    const current = await loadOrCreatePlayerId();
    const older: PlayerId = { id: 'older-device', createdAt: current.createdAt - 10 };
    localStorage.setItem(PLAYER_STORAGE_KEY, JSON.stringify(older));
    expect(await loadOrCreatePlayerId()).toEqual(older);
    const sameTime: PlayerId = { id: 'from-local', createdAt: older.createdAt };
    localStorage.setItem(PLAYER_STORAGE_KEY, JSON.stringify(sameTime));
    expect(await loadOrCreatePlayerId()).toEqual(sameTime);
  });
});
