/**
 * 家庭云同步。只靠家庭口令，不注册账号。
 *
 * 启动：node server/index.js
 * 环境变量：PORT（默认 8787）、DATA_FILE（默认 ./data/profiles.json）
 *
 * 接口：
 *   GET /api/profile/:familyKey/:playerId
 *   PUT /api/profile/:familyKey/:playerId
 * 反向代理若挂在 /api/sync 下，同样认 /api/sync/profile/:familyKey/:playerId。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PATHS = [
  /^\/api\/profile\/([^/]+)\/([^/]+)\/?$/,
  /^\/api\/sync\/profile\/([^/]+)\/([^/]+)\/?$/,
];

function gamesOf(profile) {
  if (!profile || typeof profile !== 'object') return 0;
  const top = Number(profile.games) || 0;
  const life = Number(profile.lifetime && profile.lifetime.games) || 0;
  return Math.max(top, life);
}

export function shouldAcceptUpload(incoming, stored) {
  if (!stored) return true;
  const inRev = Number(incoming && incoming.revision) || 0;
  const storedRev = Number(stored.revision) || 0;
  return inRev > storedRev || gamesOf(incoming) > gamesOf(stored);
}

function safeKey(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || text.length > 80) return null;
  if (text.includes('/') || text.includes('\\') || text.includes('\0') || text.includes('..')) return null;
  return text;
}

function matchPath(pathname) {
  for (const pattern of PATHS) {
    const found = pattern.exec(pathname);
    if (!found) continue;
    const familyKey = safeKey(decodeURIComponent(found[1]));
    const playerId = safeKey(decodeURIComponent(found[2]));
    if (!familyKey || !playerId) return { invalid: true };
    return { familyKey, playerId };
  }
  return null;
}

function readStore(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.profiles) return { profiles: {} };
    return parsed;
  } catch {
    return { profiles: {} };
  }
}

function writeStore(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

function send(res, status, body) {
  const raw = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, PUT, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'content-length': Buffer.byteLength(raw),
  });
  res.end(raw);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

export function createSyncServer(dataFile) {
  let chain = Promise.resolve();
  const exclusive = (task) => {
    const run = chain.then(task, task);
    chain = run.then(() => undefined, () => undefined);
    return run;
  };

  return http.createServer((req, res) => {
    if (!req.url || !req.method) {
      send(res, 400, { error: 'bad request' });
      return;
    }
    if (req.method === 'OPTIONS') {
      send(res, 204, {});
      return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    const hit = matchPath(url.pathname);
    if (!hit) {
      send(res, 404, { error: 'not found' });
      return;
    }
    if (hit.invalid) {
      send(res, 400, { error: 'bad key' });
      return;
    }
    const slot = `${hit.familyKey}\u0000${hit.playerId}`;
    if (req.method === 'GET') {
      void exclusive(async () => {
        const store = readStore(dataFile);
        const row = store.profiles[slot];
        if (!row) {
          send(res, 404, { profile: null, revision: 0 });
          return;
        }
        send(res, 200, { profile: row.profile, revision: row.profile.revision ?? 0 });
      });
      return;
    }
    if (req.method === 'PUT') {
      void readBody(req)
        .then((incoming) => exclusive(async () => {
          if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
            send(res, 400, { error: 'bad profile' });
            return;
          }
          const store = readStore(dataFile);
          const current = store.profiles[slot]?.profile ?? null;
          if (!shouldAcceptUpload(incoming, current)) {
            send(res, 409, { error: 'conflict', profile: current, revision: current?.revision ?? 0 });
            return;
          }
          store.profiles[slot] = { profile: incoming };
          writeStore(dataFile, store);
          send(res, 200, { profile: incoming, revision: incoming.revision ?? 0 });
        }))
        .catch(() => {
          if (!res.headersSent) send(res, 400, { error: 'bad json' });
        });
      return;
    }
    send(res, 405, { error: 'method' });
  });
}

export function startSyncServer({ port = 0, dataFile, host = '127.0.0.1' } = {}) {
  const file = dataFile ?? path.join(process.cwd(), 'data', 'profiles.json');
  const server = createSyncServer(file);
  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const address = server.address();
      resolve({
        port: typeof address === 'object' && address ? address.port : port,
        close: () => new Promise((done, fail) => {
          server.close((error) => (error ? fail(error) : done()));
        }),
      });
    });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 8787;
  const dataFile = process.env.DATA_FILE || path.join(process.cwd(), 'data', 'profiles.json');
  void startSyncServer({ port, dataFile, host: '0.0.0.0' }).then((running) => {
    process.stdout.write(`家庭云同步已开，端口 ${running.port}\n`);
  });
}
