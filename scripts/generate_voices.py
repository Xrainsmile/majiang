#!/usr/bin/env python3
"""
============================================================
  CosyVoice 四川话语音批量生成脚本
  为麻将游戏生成所有语音文件（报牌 + 聊天 + 操作）
  
  使用方法：
    # CosyVoice 本地生成（默认，需已部署 CosyVoice2）
    cd ~/CosyVoice && source venv/bin/activate
    python ~/GAMES/majiang/scripts/generate_voices.py
    
    # Edge-TTS 备选（免费普通话）
    VOICE_GEN_MODE=edge_tts python3 scripts/generate_voices.py
============================================================
"""

import os
import sys
import json
import subprocess
from pathlib import Path

# ============================================================
#  配置
# ============================================================

OUTPUT_DIR = Path(__file__).parent.parent / "public" / "voices"
COSYVOICE_DIR = os.environ.get("COSYVOICE_DIR", os.path.expanduser("~/CosyVoice"))
MODE = os.environ.get("VOICE_GEN_MODE", "local")

# ============================================================
#  所有需要生成的语音文本
# ============================================================

TILE_NAMES = {
    "zigong": {
        11: "幺鸡", 12: "二条", 13: "三条", 14: "四条", 15: "五条",
        16: "六条", 17: "七条", 18: "八条", 19: "九条",
        21: "幺筒", 22: "二筒", 23: "三筒", 24: "四筒", 25: "五筒",
        26: "六筒", 27: "七筒", 28: "八筒", 29: "九筒",
    },
    "longchang": {
        11: "幺鸡儿", 12: "二条", 13: "三条", 14: "四条", 15: "五条",
        16: "六条", 17: "七条", 18: "八条", 19: "九条",
        21: "幺筒", 22: "贰筒", 23: "三筒", 24: "四筒", 25: "五筒",
        26: "六筒", 27: "七筒", 28: "八筒", 29: "九筒",
    },
}

CHAT_TEXTS = {
    "zigong_male": [
        "哎呀，手气不错嘛！",
        "你龟儿子莫偷看我的牌哦！",
        "打个锤子嘛，又来了！",
        "要得要得，再搞一把！",
        "我今天运气要爆棚了！",
        "莫慌莫慌，我稳起的！",
        "啧啧啧，这牌硬是恼火！",
        "你们慢慢打，我先胡了哈！",
        "整起整起，雄起！",
        "安逸，太安逸了！",
        "龟儿子，我又点炮了！",
        "哦豁，完球了！",
        "来嘛来嘛，再来一盘！",
        "你这个打法硬是六！",
        "我这手牌简直没法看！",
        "算了算了，认到挨宰！",
        "清一色嘛，我看你是做梦！",
        "这把要翻盘了！",
        "你信不信我一把就清你？",
        "打牌不摆龙门阵要不得！",
        "慢慢来，我等起你！",
        "哎呀妈，这张牌来得巧！",
        "你莫乱丢哈，我等起碰！",
        "日白嘛，哪有这么好的牌！",
        "这盘棋稳如老狗！",
    ],
    "zigong_female": [
        "哎呀，手气好好哦！",
        "你不要偷看人家的牌嘛！",
        "讨厌，又输了！",
        "来嘛来嘛，再打一盘！",
        "今天运气超好的说！",
        "莫急莫急，我在想嘛！",
        "哎呀，这牌太难打了嘛！",
        "你们等一哈儿，马上就来！",
        "巴适巴适，太巴适了！",
        "好安逸哦，又赢了！",
        "哦豁，我又点炮了，气死了！",
        "哎呀妈呀，完了完了！",
        "再来一把嘛，不服气！",
        "你这个打法好厉害哦！",
        "我的牌简直惨不忍睹！",
        "算了嘛，这把认栽！",
        "你硬是要做清一色嗦？",
        "看我翻盘给你们看！",
        "你信不信我下把胡你？",
        "打牌就是要开开心心的嘛！",
        "慢点打嘛，我还没想好！",
        "哎呀，这张牌太妙了！",
        "你莫乱打嘛，我要碰的！",
        "切，哪有那么好的手气嘛！",
        "稳住稳住，我能赢！",
    ],
    "longchang_male": [
        "嘿，手气硬是可以哦！",
        "你娃儿莫偷看我牌哈！",
        "打个铲铲，又来这套！",
        "要得嘛，再整一把！",
        "今天我运气好得很！",
        "莫急莫急，我稳起！",
        "这牌恼火得很嘛！",
        "你们慢慢耍，我先胡了哈！",
        "搞快点搞快点！",
        "安逸惨了！",
        "哦豁，又点炮了，背时！",
        "完犊子了，输惨了！",
        "来来来，再来一盘！",
        "你这个水平硬是要得！",
        "我这手牌烂得很！",
        "算了算了，愿赌服输！",
        "你还在做清一色嗦？不怕我杠你？",
        "看我这把给你翻起来！",
        "你娃儿信不信我要清你？",
        "打牌不吹牛没得味道！",
        "你慢慢想，我不急！",
        "这张牌来得太是时候了！",
        "你莫乱甩牌哈，我等起碰！",
        "吹嘛，你那手牌也好不到哪去！",
        "这盘赢定了，稳当当的！",
    ],
    "longchang_female": [
        "嘿，手气好好的哦！",
        "你不要偷看嘛，讨厌！",
        "哎呀，又输了，烦死了！",
        "来嘛来嘛，再打一把！",
        "今天运气好乖哦！",
        "等哈儿嘛，我在想！",
        "这牌太难打了啦！",
        "等我一哈儿，马上来！",
        "安逸哦，手气好好！",
        "耶，又赢了，好开心！",
        "哦豁，又点炮了，好气哦！",
        "哎呀妈，完球了！",
        "不服气，再来一盘！",
        "你打得好凶哦！",
        "我的牌太差了嘛！",
        "算了嘛，这把认输！",
        "你做清一色嗦？好厉害！",
        "看我翻盘不？",
        "下把我一定胡你！",
        "打牌就是图个开心嘛！",
        "慢点慢点，我还没想好嘛！",
        "这张牌来得太好了！",
        "你不要乱丢嘛，我要碰！",
        "切，你运气好而已嘛！",
        "稳住了稳住了，我能行！",
    ],
}

ACTION_TEXTS = {
    "zigong_male": {
        "peng": ["碰！", "碰起！", "嘿嘿，碰了！", "来，碰！"],
        "gang": ["杠！", "杠起来！", "哈哈，杠了！", "开杠开杠！"],
        "hu": ["胡了！", "哈哈，胡了！", "赢了赢了！", "自摸！巴适！", "终于胡了！"],
        "hu_self": ["自摸！", "自摸了，安逸！", "哈哈哈，自摸！", "太爽了，自摸！"],
        "dianpao": ["又点炮了！", "背时，点炮了！", "哦豁，喂了！", "算了，认到！"],
        "liuju": ["流局了嗦？", "没胡到，恼火！", "又流了，切！"],
    },
    "zigong_female": {
        "peng": ["碰！", "碰了哦！", "嘻嘻，碰！", "来，碰一个！"],
        "gang": ["杠！", "杠了哦！", "好开心，杠了！", "杠起杠起！"],
        "hu": ["胡了！", "耶，胡了！", "赢了好开心！", "终于胡了！"],
        "hu_self": ["自摸！", "嘻嘻，自摸了！", "耶耶耶，自摸！", "好棒，自摸！"],
        "dianpao": ["哎呀，点炮了！", "气死了，又点炮！", "讨厌，喂了！", "算了嘛！"],
        "liuju": ["流局了？好可惜！", "没胡到，好气哦！", "又流了，烦死了！"],
    },
    "longchang_male": {
        "peng": ["碰！", "碰起来！", "嘿，碰了！", "来来，碰！"],
        "gang": ["杠！", "杠起！", "开杠了哈！", "杠杠杠！"],
        "hu": ["胡了！", "哈哈，胡了！", "赢了嘛！", "这把稳！"],
        "hu_self": ["自摸！", "自摸了，安逸得很！", "哈哈，自摸！", "爽，自摸！"],
        "dianpao": ["点炮了，背时！", "又喂了，切！", "哦豁，栽了！", "认到算了！"],
        "liuju": ["流局了嗦？", "恼火，没胡到！", "又流了，下把再来！"],
    },
    "longchang_female": {
        "peng": ["碰！", "碰了哟！", "嘻嘻碰！", "碰一个！"],
        "gang": ["杠！", "杠了哟！", "耶，杠了！", "杠起来嘛！"],
        "hu": ["胡了！", "耶耶，胡了！", "赢了好高兴！", "终于胡了嘛！"],
        "hu_self": ["自摸！", "嘻嘻自摸了！", "自摸好开心！", "太棒了自摸！"],
        "dianpao": ["哎呀点炮了！", "好气呀又点炮！", "讨厌喂了！", "算了算了嘛！"],
        "liuju": ["流了嗦？可惜！", "没胡到好气哦！", "又流了烦人！"],
    },
}


def collect_all_tasks():
    """收集所有需要生成的任务"""
    tasks = []

    # 牌名语音
    for dialect, tiles in TILE_NAMES.items():
        for code, text in tiles.items():
            for gender in ["male", "female"]:
                fname = f"tile_{dialect}_{gender}_{code}.mp3"
                tasks.append({
                    "text": text, "file": str(OUTPUT_DIR / fname),
                    "filename": fname, "dialect": dialect, "gender": gender,
                    "category": "tile",
                })

    # 聊天语音
    for key, texts in CHAT_TEXTS.items():
        parts = key.split("_")
        dialect, gender = parts[0], parts[1]
        for i, text in enumerate(texts):
            fname = f"chat_{key}_{i}.mp3"
            tasks.append({
                "text": text, "file": str(OUTPUT_DIR / fname),
                "filename": fname, "dialect": dialect, "gender": gender,
                "category": "chat",
            })

    # 操作语音
    for key, actions in ACTION_TEXTS.items():
        parts = key.split("_")
        dialect, gender = parts[0], parts[1]
        for action, texts in actions.items():
            for i, text in enumerate(texts):
                fname = f"action_{key}_{action}_{i}.mp3"
                tasks.append({
                    "text": text, "file": str(OUTPUT_DIR / fname),
                    "filename": fname, "dialect": dialect, "gender": gender,
                    "category": "action", "action": action,
                })

    return tasks


def wav_to_mp3(wav_path, mp3_path):
    """使用 sox 或 ffmpeg 将 wav 转为 mp3"""
    try:
        subprocess.run(
            ["sox", wav_path, "-C", "128", mp3_path],
            check=True, capture_output=True
        )
        return True
    except (subprocess.CalledProcessError, FileNotFoundError):
        pass
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-i", wav_path, "-b:a", "128k", mp3_path],
            check=True, capture_output=True
        )
        return True
    except (subprocess.CalledProcessError, FileNotFoundError):
        # 如果都没有，直接用 wav（重命名）
        import shutil
        shutil.copy2(wav_path, mp3_path)
        return True


# ============================================================
#  CosyVoice 本地生成
# ============================================================

def generate_via_cosyvoice(tasks):
    """使用本地 CosyVoice2 模型生成（zero_shot 模式，不会读出指令文本）"""
    sys.path.insert(0, COSYVOICE_DIR)
    sys.path.insert(0, os.path.join(COSYVOICE_DIR, 'third_party', 'Matcha-TTS'))

    import torchaudio
    from cosyvoice.cli.cosyvoice import CosyVoice2

    print("正在加载 CosyVoice2-0.5B 模型...")
    model_dir = os.path.join(COSYVOICE_DIR, "pretrained_models", "CosyVoice2-0.5B")
    model = CosyVoice2(model_dir, load_jit=False, load_trt=False)
    print("✅ 模型加载完成！")

    # 参考音频及其对应文本（zero_shot 模式必须提供 prompt_text）
    # 默认参考音频（注意：这是女声，仅作为回退）
    default_prompt_wav = os.path.join(COSYVOICE_DIR, "asset", "zero_shot_prompt.wav")
    default_prompt_text = "希望你以后能够做的比我还好呦。"

    # 检查是否有自定义参考音频（支持 .wav 和 .m4a 格式）
    ref_audio_dir = Path(__file__).parent / "ref_audio"
    custom_prompts = {}
    for ext in ("*.wav", "*.m4a", "*.mp3"):
        for f in ref_audio_dir.glob(ext):
            key = f.stem  # e.g. "zigong_male", "longchang_female"
            # 查找对应的 prompt_text 文件
            txt_file = f.with_suffix('.txt')
            if txt_file.exists():
                prompt_text = txt_file.read_text(encoding='utf-8').strip()
            else:
                prompt_text = default_prompt_text
            
            # 如果是 m4a/mp3 格式，先转换为 wav
            wav_path = f
            if f.suffix in ('.m4a', '.mp3'):
                wav_converted = f.with_suffix('.wav')
                if not wav_converted.exists():
                    print(f"  🔄 转换 {f.name} → {wav_converted.name}")
                    try:
                        subprocess.run(
                            ['ffmpeg', '-i', str(f), '-ar', '22050', '-ac', '1', str(wav_converted)],
                            capture_output=True, check=True
                        )
                    except (subprocess.CalledProcessError, FileNotFoundError):
                        print(f"    ⚠️ 转换失败，请手动将 {f.name} 转换为 .wav")
                        continue
                wav_path = wav_converted
            
            custom_prompts[key] = {"wav": str(wav_path), "text": prompt_text}
            print(f"  📎 找到自定义参考音频: {f.name} (key={key})")

    import time
    total = len(tasks)
    success = 0
    failed = []
    start_all = time.time()

    for i, task in enumerate(tasks):
        filepath = task["file"]

        # 跳过已存在的文件
        if os.path.exists(filepath) and os.path.getsize(filepath) > 500:
            print(f"  [{i+1}/{total}] 跳过: {task['filename']}")
            success += 1
            continue

        dialect = task["dialect"]
        gender = task["gender"]
        text = task["text"]

        # 选择参考音频（按优先级：方言+性别 > 仅性别 > 仅方言 > 默认）
        ref_key = f"{dialect}_{gender}"
        if ref_key in custom_prompts:
            ref_wav = custom_prompts[ref_key]["wav"]
            ref_text = custom_prompts[ref_key]["text"]
        elif gender in custom_prompts:
            # 通用性别参考音频（不区分方言）
            ref_wav = custom_prompts[gender]["wav"]
            ref_text = custom_prompts[gender]["text"]
        else:
            # 尝试跨方言匹配同性别
            alt_key = None
            for k in custom_prompts:
                if k.endswith(f"_{gender}"):
                    alt_key = k
                    break
            if alt_key:
                ref_wav = custom_prompts[alt_key]["wav"]
                ref_text = custom_prompts[alt_key]["text"]
            else:
                ref_wav = default_prompt_wav
                ref_text = default_prompt_text
                if i == 0 or (i > 0 and tasks[i-1].get("gender") != gender):
                    print(f"    ⚠️  缺少 {ref_key} 参考音频，使用默认女声（音色可能不匹配！）")
                    print(f"       请在 scripts/ref_audio/ 放置 {ref_key}.wav 文件")

        elapsed_str = ""
        if i > 0:
            avg = (time.time() - start_all) / max(success, 1)
            remain = avg * (total - i)
            elapsed_str = f" (预计剩余 {remain/60:.0f}分钟)"

        print(f"  [{i+1}/{total}] {task['filename']} - \"{text}\"{elapsed_str}")

        try:
            tts_audio = None
            # 使用 zero_shot 模式：只克隆声音，不读出指令
            for chunk in model.inference_zero_shot(text, ref_text, ref_wav):
                tts_audio = chunk['tts_speech']

            if tts_audio is not None:
                os.makedirs(os.path.dirname(filepath), exist_ok=True)
                # 先保存为 wav
                wav_tmp = filepath.replace('.mp3', '.wav')
                torchaudio.save(wav_tmp, tts_audio, 22050)
                # 转为 mp3
                wav_to_mp3(wav_tmp, filepath)
                # 删除临时 wav
                if os.path.exists(wav_tmp) and wav_tmp != filepath:
                    os.remove(wav_tmp)
                success += 1
            else:
                print(f"    ⚠️ 空音频")
                failed.append(task)

        except Exception as e:
            print(f"    ❌ 错误: {e}")
            failed.append(task)

    return success, failed


# ============================================================
#  Edge-TTS 备选
# ============================================================

def generate_via_edge_tts(tasks):
    """使用 Edge-TTS 作为备选"""
    try:
        import edge_tts
        import asyncio
    except ImportError:
        print("❌ 请先安装 edge-tts: pip3 install edge-tts")
        return 0, tasks

    # 自贡方言用的语音：男=云希（年轻男声），女=晓依（年轻女声）
    VOICE_MAP = {
        "male": "zh-CN-YunxiNeural",
        "female": "zh-CN-XiaoyiNeural",
    }
    # 隆昌方言用的语音：男=云健（成熟男声），女=晓晓（活泼女声）
    VOICE_MAP_ALT = {
        "male": "zh-CN-YunjianNeural",
        "female": "zh-CN-XiaoxiaoNeural",
    }

    total = len(tasks)
    success = 0
    failed = []

    async def generate_one(task):
        filepath = task["file"]
        if os.path.exists(filepath) and os.path.getsize(filepath) > 1000:
            return True
        gender = task["gender"]
        dialect = task["dialect"]
        text = task["text"]
        voice_map = VOICE_MAP if dialect == "zigong" else VOICE_MAP_ALT
        voice = voice_map[gender]
        # 加大男女声差异：男声更低沉缓慢，女声更明亮轻快
        rate = "+8%" if gender == "female" else "-8%"
        pitch = "+15Hz" if gender == "female" else "-25Hz"
        try:
            communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch)
            os.makedirs(os.path.dirname(filepath), exist_ok=True)
            await communicate.save(filepath)
            return True
        except Exception as e:
            print(f"    ❌ Edge-TTS 错误: {e}")
            return False

    async def generate_all():
        nonlocal success, failed
        for i, task in enumerate(tasks):
            filepath = task["file"]
            if os.path.exists(filepath) and os.path.getsize(filepath) > 1000:
                print(f"  [{i+1}/{total}] 跳过: {task['filename']}")
                success += 1
                continue
            print(f"  [{i+1}/{total}] {task['filename']} - \"{task['text']}\"")
            ok = await generate_one(task)
            if ok:
                success += 1
            else:
                failed.append(task)

    asyncio.run(generate_all())
    return success, failed


# ============================================================
#  主流程
# ============================================================

def main():
    print("=" * 60)
    print("  🀄 麻将语音批量生成工具")
    print("=" * 60)

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    tasks = collect_all_tasks()

    tile_count = len(TILE_NAMES['zigong']) * 2 * 2
    chat_count = sum(len(v) for v in CHAT_TEXTS.values())
    action_count = sum(len(t) for acts in ACTION_TEXTS.values() for t in acts.values())
    print(f"\n📊 统计:")
    print(f"   牌名语音: {tile_count} 个")
    print(f"   聊天语音: {chat_count} 个")
    print(f"   操作语音: {action_count} 个")
    print(f"   总计: {len(tasks)} 个音频文件")
    print(f"\n🔧 生成模式: {MODE}")
    print(f"📁 输出目录: {OUTPUT_DIR}")

    # 清除旧音频（支持多种模式）
    regen_target = os.environ.get("FORCE_REGEN", "")
    if regen_target:
        import glob
        if regen_target == "male":
            # 只重新生成男声音频
            print("\n🗑️  清除旧的男声音频文件...")
            count = 0
            for f in glob.glob(str(OUTPUT_DIR / "*_male_*.mp3")):
                os.remove(f)
                count += 1
            print(f"   已清除 {count} 个男声音频")
        elif regen_target == "female":
            print("\n🗑️  清除旧的女声音频文件...")
            count = 0
            for f in glob.glob(str(OUTPUT_DIR / "*_female_*.mp3")):
                os.remove(f)
                count += 1
            print(f"   已清除 {count} 个女声音频")
        else:
            # FORCE_REGEN=1 或其他值 → 全部重新生成
            print("\n🗑️  清除所有旧音频文件...")
            count = 0
            for f in glob.glob(str(OUTPUT_DIR / "*.mp3")):
                os.remove(f)
                count += 1
            print(f"   已清除 {count} 个音频")

    print(f"\n🎙️  开始生成语音...\n")

    import time
    start = time.time()

    if MODE == "local":
        success, failed = generate_via_cosyvoice(tasks)
    elif MODE == "edge_tts":
        success, failed = generate_via_edge_tts(tasks)
    else:
        print(f"❌ 未知模式: {MODE}，支持: local, edge_tts")
        sys.exit(1)

    elapsed = time.time() - start

    # 生成清单 manifest.json
    manifest = {"tiles": {}, "chat": {}, "action": {}}

    for dialect, tiles in TILE_NAMES.items():
        manifest["tiles"][dialect] = {}
        for code, text in tiles.items():
            manifest["tiles"][dialect][str(code)] = {
                "text": text,
                "male": f"tile_{dialect}_male_{code}.mp3",
                "female": f"tile_{dialect}_female_{code}.mp3",
            }

    for key, texts in CHAT_TEXTS.items():
        manifest["chat"][key] = []
        for i, text in enumerate(texts):
            manifest["chat"][key].append({"text": text, "file": f"chat_{key}_{i}.mp3"})

    for key, actions in ACTION_TEXTS.items():
        manifest["action"][key] = {}
        for action, texts in actions.items():
            manifest["action"][key][action] = []
            for i, text in enumerate(texts):
                manifest["action"][key][action].append({"text": text, "file": f"action_{key}_{action}_{i}.mp3"})

    manifest_path = OUTPUT_DIR / "manifest.json"
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print(f"\n{'=' * 60}")
    print(f"✅ 完成！成功: {success}/{len(tasks)}, 耗时: {elapsed/60:.1f} 分钟")
    if failed:
        print(f"❌ 失败: {len(failed)} 个")
        for t in failed[:10]:
            print(f"   - {t['filename']}: {t['text']}")
    print(f"📄 清单: {manifest_path}")
    print(f"{'=' * 60}")


if __name__ == "__main__":
    main()
