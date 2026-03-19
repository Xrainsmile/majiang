/**
 * ============================================================
 *  历史名人随机名字库
 *  150 位历史名人（中外古今），记录性别
 *  每局随机分配给4个玩家
 * ============================================================
 */

export type Gender = 'male' | 'female';

export interface NameEntry {
  name: string;
  gender: Gender;
}

/** 150 位历史名人名字库 */
export const NAME_POOL: NameEntry[] = [
  // ===== 中国古代（男） =====
  { name: '李白', gender: 'male' },
  { name: '杜甫', gender: 'male' },
  { name: '苏轼', gender: 'male' },
  { name: '曹操', gender: 'male' },
  { name: '诸葛亮', gender: 'male' },
  { name: '关羽', gender: 'male' },
  { name: '赵云', gender: 'male' },
  { name: '张飞', gender: 'male' },
  { name: '刘备', gender: 'male' },
  { name: '孙权', gender: 'male' },
  { name: '周瑜', gender: 'male' },
  { name: '司马懿', gender: 'male' },
  { name: '项羽', gender: 'male' },
  { name: '韩信', gender: 'male' },
  { name: '张良', gender: 'male' },
  { name: '秦始皇', gender: 'male' },
  { name: '李世民', gender: 'male' },
  { name: '朱元璋', gender: 'male' },
  { name: '岳飞', gender: 'male' },
  { name: '辛弃疾', gender: 'male' },
  { name: '陆游', gender: 'male' },
  { name: '白居易', gender: 'male' },
  { name: '王维', gender: 'male' },
  { name: '孟浩然', gender: 'male' },
  { name: '柳宗元', gender: 'male' },
  { name: '韩愈', gender: 'male' },
  { name: '欧阳修', gender: 'male' },
  { name: '王安石', gender: 'male' },
  { name: '范仲淹', gender: 'male' },
  { name: '包拯', gender: 'male' },
  { name: '狄仁杰', gender: 'male' },
  { name: '孔子', gender: 'male' },
  { name: '孟子', gender: 'male' },
  { name: '老子', gender: 'male' },
  { name: '庄子', gender: 'male' },
  { name: '墨子', gender: 'male' },
  { name: '荀子', gender: 'male' },
  { name: '孙子', gender: 'male' },
  { name: '鬼谷子', gender: 'male' },
  { name: '华佗', gender: 'male' },
  { name: '张仲景', gender: 'male' },
  { name: '扁鹊', gender: 'male' },
  { name: '蔡伦', gender: 'male' },
  { name: '张衡', gender: 'male' },
  { name: '祖冲之', gender: 'male' },
  { name: '沈括', gender: 'male' },
  { name: '徐霞客', gender: 'male' },
  { name: '郑和', gender: 'male' },
  { name: '曹植', gender: 'male' },
  { name: '陶渊明', gender: 'male' },

  // ===== 中国古代（女） =====
  { name: '武则天', gender: 'female' },
  { name: '王昭君', gender: 'female' },
  { name: '貂蝉', gender: 'female' },
  { name: '杨玉环', gender: 'female' },
  { name: '西施', gender: 'female' },
  { name: '花木兰', gender: 'female' },
  { name: '李清照', gender: 'female' },
  { name: '卓文君', gender: 'female' },
  { name: '蔡文姬', gender: 'female' },
  { name: '班昭', gender: 'female' },
  { name: '孙尚香', gender: 'female' },
  { name: '甄宓', gender: 'female' },
  { name: '上官婉儿', gender: 'female' },
  { name: '薛涛', gender: 'female' },
  { name: '鱼玄机', gender: 'female' },
  { name: '谢道韫', gender: 'female' },
  { name: '梁红玉', gender: 'female' },
  { name: '秦良玉', gender: 'female' },
  { name: '穆桂英', gender: 'female' },
  { name: '孝庄', gender: 'female' },

  // ===== 中国近现代（男） =====
  { name: '鲁迅', gender: 'male' },
  { name: '老舍', gender: 'male' },
  { name: '巴金', gender: 'male' },
  { name: '茅盾', gender: 'male' },
  { name: '沈从文', gender: 'male' },
  { name: '钱钟书', gender: 'male' },
  { name: '梁启超', gender: 'male' },
  { name: '胡适', gender: 'male' },
  { name: '蔡元培', gender: 'male' },
  { name: '陈寅恪', gender: 'male' },
  { name: '华罗庚', gender: 'male' },
  { name: '钱学森', gender: 'male' },
  { name: '邓稼先', gender: 'male' },
  { name: '袁隆平', gender: 'male' },
  { name: '詹天佑', gender: 'male' },

  // ===== 中国近现代（女） =====
  { name: '林徽因', gender: 'female' },
  { name: '张爱玲', gender: 'female' },
  { name: '冰心', gender: 'female' },
  { name: '萧红', gender: 'female' },
  { name: '秋瑾', gender: 'female' },
  { name: '宋庆龄', gender: 'female' },
  { name: '邓颖超', gender: 'female' },
  { name: '何香凝', gender: 'female' },

  // ===== 外国（男） =====
  { name: '亚里士多德', gender: 'male' },
  { name: '柏拉图', gender: 'male' },
  { name: '苏格拉底', gender: 'male' },
  { name: '凯撒', gender: 'male' },
  { name: '亚历山大', gender: 'male' },
  { name: '拿破仑', gender: 'male' },
  { name: '牛顿', gender: 'male' },
  { name: '爱因斯坦', gender: 'male' },
  { name: '达芬奇', gender: 'male' },
  { name: '莎士比亚', gender: 'male' },
  { name: '贝多芬', gender: 'male' },
  { name: '莫扎特', gender: 'male' },
  { name: '巴赫', gender: 'male' },
  { name: '梵高', gender: 'male' },
  { name: '毕加索', gender: 'male' },
  { name: '达尔文', gender: 'male' },
  { name: '伽利略', gender: 'male' },
  { name: '哥白尼', gender: 'male' },
  { name: '爱迪生', gender: 'male' },
  { name: '特斯拉', gender: 'male' },
  { name: '高斯', gender: 'male' },
  { name: '欧拉', gender: 'male' },
  { name: '阿基米德', gender: 'male' },
  { name: '哥伦布', gender: 'male' },
  { name: '麦哲伦', gender: 'male' },
  { name: '马可波罗', gender: 'male' },
  { name: '托尔斯泰', gender: 'male' },
  { name: '雨果', gender: 'male' },
  { name: '巴尔扎克', gender: 'male' },
  { name: '歌德', gender: 'male' },
  { name: '但丁', gender: 'male' },
  { name: '荷马', gender: 'male' },
  { name: '海明威', gender: 'male' },
  { name: '马克吐温', gender: 'male' },
  { name: '卓别林', gender: 'male' },
  { name: '成吉思汗', gender: 'male' },
  { name: '林肯', gender: 'male' },
  { name: '甘地', gender: 'male' },
  { name: '玻尔', gender: 'male' },
  { name: '费曼', gender: 'male' },
  { name: '霍金', gender: 'male' },

  // ===== 外国（女） =====
  { name: '居里夫人', gender: 'female' },
  { name: '南丁格尔', gender: 'female' },
  { name: '简奥斯汀', gender: 'female' },
  { name: '玛丽莲梦露', gender: 'female' },
  { name: '赫本', gender: 'female' },
  { name: '海伦凯勒', gender: 'female' },
  { name: '特蕾莎', gender: 'female' },
  { name: '克娄巴特拉', gender: 'female' },
  { name: '圣女贞德', gender: 'female' },
  { name: '弗里达', gender: 'female' },
  { name: '维多利亚', gender: 'female' },
  { name: '伍尔夫', gender: 'female' },
  { name: '波伏娃', gender: 'female' },
];

/**
 * 从名字库中随机抽取 n 个不重复的名字
 */
export function pickRandomNames(count: number): NameEntry[] {
  const pool = [...NAME_POOL];
  const result: NameEntry[] = [];

  for (let i = 0; i < count && pool.length > 0; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    result.push(pool[idx]);
    pool.splice(idx, 1);
  }

  return result;
}

/**
 * 为四个玩家分配随机名字
 * index 0 = 人类玩家（固定为"本"，男性）
 * index 1~3 = AI（随机名字）
 */
export function assignPlayerNames(): NameEntry[] {
  const humanPlayer: NameEntry = { name: '本', gender: 'male' };
  const aiPlayers = pickRandomNames(3);
  return [humanPlayer, ...aiPlayers];
}
