/** 茶馆装扮。桌布改牌桌主色，头像框只改菜单上的一圈边。 */

export interface TableTheme {
  readonly id: string;
  readonly kind: 'table';
  readonly name: string;
  readonly price: number;
  readonly tableBg: string;
  readonly feltDark: string;
}

export interface AvatarFrame {
  readonly id: string;
  readonly kind: 'frame';
  readonly name: string;
  readonly price: number;
  readonly color: string;
}

export type CosmeticItem = TableTheme | AvatarFrame;

export const TABLE_THEMES: readonly TableTheme[] = [
  { id: 'classic', kind: 'table', name: '经典墨绿', price: 0, tableBg: '#0f3d2e', feltDark: '#0a2a20' },
  { id: 'celadon', kind: 'table', name: '竹影青瓷', price: 5_000, tableBg: '#16424a', feltDark: '#0e2e34' },
  { id: 'rosewood', kind: 'table', name: '红木茶馆', price: 15_000, tableBg: '#4a251c', feltDark: '#2a120e' },
  { id: 'festival', kind: 'table', name: '新春鸿运', price: 30_000, tableBg: '#6b1d24', feltDark: '#3d1014' },
];

export const AVATAR_FRAMES: readonly AvatarFrame[] = [
  { id: 'plain', kind: 'frame', name: '素金细边', price: 0, color: '#e8c36a' },
  { id: 'celadon-frame', kind: 'frame', name: '青瓷描边', price: 5_000, color: '#8fd0c4' },
  { id: 'rosewood-frame', kind: 'frame', name: '红木描金', price: 15_000, color: '#d4a056' },
  { id: 'festival-frame', kind: 'frame', name: '新春金边', price: 30_000, color: '#ffd56a' },
];

export const COSMETIC_ITEMS: readonly CosmeticItem[] = [...TABLE_THEMES, ...AVATAR_FRAMES];

export interface CosmeticsState {
  readonly owned: readonly string[];
  readonly table: string;
  readonly frame: string;
}

const FREE_IDS = ['classic', 'plain'] as const;

export function cosmeticById(id: string): CosmeticItem | undefined {
  return COSMETIC_ITEMS.find((item) => item.id === id);
}

export function themeById(id: string): TableTheme {
  return TABLE_THEMES.find((item) => item.id === id) ?? TABLE_THEMES[0];
}

export function frameById(id: string): AvatarFrame {
  return AVATAR_FRAMES.find((item) => item.id === id) ?? AVATAR_FRAMES[0];
}

export function defaultCosmetics(): CosmeticsState {
  return { owned: ['classic', 'plain'], table: 'classic', frame: 'plain' };
}

export function avatarGlyph(avatar: string): string {
  if (avatar === 'bamboo') return '竹';
  if (avatar === 'lotus') return '莲';
  if (avatar === 'mahjong') return '雀';
  return '茶';
}

function uniqueOwned(ids: readonly string[]): string[] {
  const owned = new Set<string>(FREE_IDS);
  for (const id of ids) {
    if (cosmeticById(id)) owned.add(id);
  }
  return [...owned];
}

export function normalizeCosmetics(raw: unknown): CosmeticsState {
  const fallback = defaultCosmetics();
  if (typeof raw !== 'object' || raw === null) return fallback;
  const row = raw as Record<string, unknown>;
  const owned = uniqueOwned(Array.isArray(row.owned) ? row.owned.filter((id): id is string => typeof id === 'string') : []);
  const table = typeof row.table === 'string' && owned.includes(row.table) && themeById(row.table).id === row.table
    ? row.table
    : 'classic';
  const frame = typeof row.frame === 'string' && owned.includes(row.frame) && frameById(row.frame).id === row.frame
    ? row.frame
    : 'plain';
  return { owned, table, frame };
}

export function mergeCosmetics(left: CosmeticsState, right: CosmeticsState): CosmeticsState {
  const owned = uniqueOwned([...left.owned, ...right.owned]);
  return {
    owned,
    table: owned.includes(right.table) ? right.table : left.table,
    frame: owned.includes(right.frame) ? right.frame : left.frame,
  };
}

export function sameCosmetics(left: CosmeticsState, right: CosmeticsState): boolean {
  if (left.table !== right.table || left.frame !== right.frame) return false;
  if (left.owned.length !== right.owned.length) return false;
  const rightSet = new Set(right.owned);
  return left.owned.every((id) => rightSet.has(id));
}

export function buyCosmetic(
  state: CosmeticsState,
  beans: number,
  id: string,
): { state: CosmeticsState; beans: number } | { error: string } {
  const item = cosmeticById(id);
  if (!item) return { error: '没有这件装扮' };
  if (state.owned.includes(id)) return { error: '已经有了' };
  if (beans < item.price) return { error: '豆子不够' };
  const owned = uniqueOwned([...state.owned, id]);
  const next: CosmeticsState = item.kind === 'table'
    ? { owned, table: id, frame: state.frame }
    : { owned, table: state.table, frame: id };
  return { state: next, beans: beans - item.price };
}

export function equipCosmetic(state: CosmeticsState, id: string): CosmeticsState | null {
  if (!state.owned.includes(id)) return null;
  const item = cosmeticById(id);
  if (!item) return null;
  if (item.kind === 'table') return { ...state, table: id };
  return { ...state, frame: id };
}
