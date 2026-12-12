import type { SuitName } from '../engine/tiles';
import man1 from './faces/Man1.svg?url';
import man2 from './faces/Man2.svg?url';
import man3 from './faces/Man3.svg?url';
import man4 from './faces/Man4.svg?url';
import man5 from './faces/Man5.svg?url';
import man6 from './faces/Man6.svg?url';
import man7 from './faces/Man7.svg?url';
import man8 from './faces/Man8.svg?url';
import man9 from './faces/Man9.svg?url';
import pin1 from './faces/Pin1.svg?url';
import pin2 from './faces/Pin2.svg?url';
import pin3 from './faces/Pin3.svg?url';
import pin4 from './faces/Pin4.svg?url';
import pin5 from './faces/Pin5.svg?url';
import pin6 from './faces/Pin6.svg?url';
import pin7 from './faces/Pin7.svg?url';
import pin8 from './faces/Pin8.svg?url';
import pin9 from './faces/Pin9.svg?url';
import sou1 from './faces/Sou1.svg?url';
import sou2 from './faces/Sou2.svg?url';
import sou3 from './faces/Sou3.svg?url';
import sou4 from './faces/Sou4.svg?url';
import sou5 from './faces/Sou5.svg?url';
import sou6 from './faces/Sou6.svg?url';
import sou7 from './faces/Sou7.svg?url';
import sou8 from './faces/Sou8.svg?url';
import sou9 from './faces/Sou9.svg?url';

/**
 * 牌面图案：FluffyStuff/riichi-mahjong-tiles Regular，CC0。
 * 万 = Man，条 = Sou，筒 = Pin。只取花纹，底仍用本项目的象牙牌面。
 */
const FACES: Record<SuitName, readonly string[]> = {
  wan: [man1, man2, man3, man4, man5, man6, man7, man8, man9],
  tiao: [sou1, sou2, sou3, sou4, sou5, sou6, sou7, sou8, sou9],
  tong: [pin1, pin2, pin3, pin4, pin5, pin6, pin7, pin8, pin9],
};

export function faceSvgUrl(suit: SuitName, rank: number): string {
  const url = FACES[suit][rank];
  if (!url) throw new Error(`缺少牌面 ${suit} ${rank + 1}`);
  return url;
}
