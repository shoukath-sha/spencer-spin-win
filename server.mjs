import http from 'node:http';
import fs from 'node:fs/promises';
import { existsSync, createReadStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DB_FILE = path.join(DATA_DIR, 'spins.json');
const PORT = Number(process.env.PORT) || 4173;
const HOST = process.env.HOST || '';

const VISITOR_COOKIE = 'spencer_visitor_id';
const LOCK_COOKIE = 'spencer_user_spun';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
};

function createEmptyDb() {
  return {
    campaignId: crypto.randomUUID(),
    totalSpins: 0,
    spins: [],
    visitors: {},
    updatedAt: new Date().toISOString(),
  };
}

let writeQueue = Promise.resolve();

function runSerialized(task) {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => {});
  return next;
}

async function ensureDb() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  if (!existsSync(DB_FILE)) {
    const initial = createEmptyDb();
    await fs.writeFile(DB_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }

  try {
    const raw = await fs.readFile(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid DB structure');
    }
    return {
      campaignId: typeof parsed.campaignId === 'string' && parsed.campaignId
        ? parsed.campaignId
        : crypto.randomUUID(),
      totalSpins: Number.isFinite(parsed.totalSpins) && parsed.totalSpins >= 0
        ? parsed.totalSpins
        : Array.isArray(parsed.spins) ? parsed.spins.length : 0,
      spins: Array.isArray(parsed.spins) ? parsed.spins : [],
      visitors: parsed.visitors && typeof parsed.visitors === 'object' ? parsed.visitors : {},
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    const reset = createEmptyDb();
    await fs.writeFile(DB_FILE, JSON.stringify(reset, null, 2), 'utf8');
    return reset;
  }
}

async function saveDb(db) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  db.updatedAt = new Date().toISOString();
  const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  await fs.rename(tmpFile, DB_FILE);
}

function getPrize(spinNumber) {
  return spinNumber % 10 === 0 ? 'Phone Case' : 'Better Luck Next Time';
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const map = {};
  for (const part of header.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (key) {
      map[key] = decodeURIComponent(val);
    }
  }
  return map;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let totalSize = 0;
  for await (const chunk of req) {
    totalSize += chunk.length;
    if (totalSize > 64 * 1024) {
      throw new Error('Request body too large');
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  return JSON.parse(text);
}

function sanitizeVisitorId(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim();
  return /^[a-zA-Z0-9_-]{8,80}$/.test(cleaned) ? cleaned : '';
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const cookies = parseCookies(req);

  if (req.method === 'GET' && pathname === '/api/state') {
    const db = await runSerialized(() => ensureDb());
    const queryVisitor = sanitizeVisitorId(urlObj.searchParams.get('visitorId') || '');
    const cookieVisitor = sanitizeVisitorId(cookies[VISITOR_COOKIE] || '');
    const visitorId = queryVisitor || cookieVisitor || crypto.randomUUID();
    const visitorRecord = db.visitors[visitorId] || null;
    const hasSpun = Boolean(visitorRecord);

    const headers = {};
    if (!cookieVisitor || cookieVisitor !== visitorId) {
      headers['Set-Cookie'] = `${VISITOR_COOKIE}=${encodeURIComponent(visitorId)}; Max-Age=31536000; Path=/; SameSite=Lax`;
    }

    sendJson(
      res,
      200,
      {
        storageMode: 'server',
        campaignId: db.campaignId,
        visitorId,
        totalSpins: db.totalSpins,
        hasSpun,
        visitorRecord,
      },
      headers
    );
    return;
  }

  if (req.method === 'POST' && pathname === '/api/spin') {
    let body = {};
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { error: 'INVALID_JSON' });
      return;
    }

    const result = await runSerialized(async () => {
      const db = await ensureDb();
      const bodyVisitor = sanitizeVisitorId(body.visitorId || '');
      const cookieVisitor = sanitizeVisitorId(cookies[VISITOR_COOKIE] || '');
      const visitorId = bodyVisitor || cookieVisitor || crypto.randomUUID();

      const existing = db.visitors[visitorId] || null;
      if (existing) {
        return {
          status: 409,
          visitorId,
          payload: {
            error: 'ALREADY_SPUN',
            storageMode: 'server',
            campaignId: db.campaignId,
            visitorId,
            totalSpins: db.totalSpins,
            record: existing,
          },
        };
      }

      const nextSpinNumber = db.totalSpins + 1;
      const prize = getPrize(nextSpinNumber);
      const record = {
        spinNumber: nextSpinNumber,
        prize,
        timestamp: new Date().toISOString(),
        visitorId,
      };

      db.totalSpins = nextSpinNumber;
      db.spins.push({
        spinNumber: record.spinNumber,
        prize: record.prize,
        timestamp: record.timestamp,
      });
      db.visitors[visitorId] = {
        spinNumber: record.spinNumber,
        prize: record.prize,
        timestamp: record.timestamp,
      };

      await saveDb(db);

      return {
        status: 200,
        visitorId,
        payload: {
          storageMode: 'server',
          campaignId: db.campaignId,
          visitorId,
          totalSpins: db.totalSpins,
          record: db.visitors[visitorId],
        },
      };
    });

    sendJson(res, result.status, result.payload, {
      'Set-Cookie': [
        `${VISITOR_COOKIE}=${encodeURIComponent(result.visitorId)}; Max-Age=31536000; Path=/; SameSite=Lax`,
        `${LOCK_COOKIE}=1; Max-Age=31536000; Path=/; SameSite=Lax`,
      ],
    });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/admin/report') {
    const db = await runSerialized(() => ensureDb());
    sendJson(res, 200, {
      storageMode: 'server',
      campaignId: db.campaignId,
      totalSpins: db.totalSpins,
      spins: db.spins,
      visitorCount: Object.keys(db.visitors).length,
      updatedAt: db.updatedAt,
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/reset') {
    const freshDb = await runSerialized(async () => {
      const db = createEmptyDb();
      await saveDb(db);
      return db;
    });

    sendJson(
      res,
      200,
      {
        ok: true,
        storageMode: 'server',
        campaignId: freshDb.campaignId,
        totalSpins: 0,
        spins: [],
      },
      {
        'Set-Cookie': [
          `${LOCK_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`,
        ],
      }
    );
    return;
  }

  sendJson(res, 404, { error: 'NOT_FOUND' });
}

async function serveStatic(res, urlObj) {
  let reqPath = '/';
  try {
    reqPath = decodeURIComponent(urlObj.pathname || '/');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (reqPath === '/') {
    reqPath = '/index.html';
  } else if (reqPath === '/admin' || reqPath === '/admin/') {
    reqPath = '/admin.html';
  }

  const resolvedPath = path.resolve(ROOT_DIR, `.${reqPath}`);
  const relative = path.relative(ROOT_DIR, resolvedPath);
  const lowerRel = relative.toLowerCase();

  if (
    relative.startsWith('..') ||
    path.isAbsolute(relative) ||
    lowerRel === 'server.mjs' ||
    lowerRel === 'package.json' ||
    lowerRel === '.gitignore' ||
    lowerRel.startsWith(`data${path.sep}`) ||
    lowerRel.startsWith(`.git${path.sep}`)
  ) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(resolvedPath);
    if (!stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(resolvedPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    createReadStream(resolvedPath).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname.startsWith('/api/')) {
      await handleApi(req, res, urlObj);
      return;
    }
    await serveStatic(res, urlObj);
  } catch (err) {
    console.error('Request error:', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end('Internal Server Error');
  }
});

await ensureDb();

const onListen = () => {
  const displayHost = HOST || 'localhost';
  console.log(`Spencer Mobiles Spin & Win server running at http://${displayHost}:${PORT}/`);
};

if (HOST) {
  server.listen(PORT, HOST, onListen);
} else {
  server.listen(PORT, onListen);
}
