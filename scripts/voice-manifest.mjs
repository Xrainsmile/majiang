import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('public/voice');
const manifestPath = path.join(root, 'manifest.json');
fs.mkdirSync(root, { recursive: true });

function collect(voiceDir) {
  const files = [];
  const wavs = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && ent.name.endsWith('.mp3')) files.push(path.relative(voiceDir, full).split(path.sep).join('/'));
      else if (ent.isFile() && ent.name.endsWith('.wav')) wavs.push(path.relative(voiceDir, full).split(path.sep).join('/'));
    }
  };
  walk(voiceDir);
  files.sort();
  return { files, wavs };
}

const voices = [];
let wavCount = 0;
for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
  if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
  const found = collect(path.join(root, ent.name));
  wavCount += found.wavs.length;
  voices.push({ id: ent.name, files: found.files });
}
voices.sort((a, b) => a.id.localeCompare(b.id, 'zh'));

fs.writeFileSync(manifestPath, `${JSON.stringify({ voices }, null, 2)}\n`);
const ready = voices.filter((voice) => voice.files.length > 0);
console.log(`语音包 ${voices.length} 套，开局可随机 ${ready.length} 套`);
for (const voice of voices) console.log(`  ${voice.id}：${voice.files.length} 个 mp3`);
if (wavCount > 0) console.log(`忽略 ${wavCount} 个 wav。public/voice 只放 mp3，避免离线包变大。`);
if (ready.length === 0) console.log('每个音色一个子目录，例如 public/voice/军儿/01_pai/wan_1.mp3。样本到位后重跑 npm run voice:manifest，再 npm run build。');
