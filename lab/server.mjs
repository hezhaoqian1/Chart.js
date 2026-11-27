import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const HOST = '127.0.0.1';
export const PORT = 17106;
export const BASE_URL = `http://${HOST}:${PORT}`;

const REPO_ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

function resolveRequestPath(rawUrl) {
  const urlPath = (rawUrl || '/').split('?')[0];
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch (err) {
    if (err instanceof URIError) {
      return null;
    }
    throw err;
  }

  if (decoded.includes('\0')) {
    return null;
  }

  const normalized = decoded.replace(/^\/+/, '');
  const fullPath = path.resolve(REPO_ROOT, normalized);
  const rootPrefix = REPO_ROOT.endsWith(path.sep) ? REPO_ROOT : `${REPO_ROOT}${path.sep}`;
  if (fullPath !== REPO_ROOT && !fullPath.startsWith(rootPrefix)) {
    return null;
  }

  const segments = normalized.split(/[\\/]/);
  for (const segment of segments) {
    if (segment.startsWith('.')) {
      return null;
    }
  }

  return fullPath;
}

function sendStatus(res, statusCode, message) {
  res.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'Content-Type': 'text/plain; charset=utf-8',
  });
  res.end(message);
}

function handleRequest(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendStatus(res, 405, 'Method Not Allowed');
    return;
  }

  const cleanUrl = (req.url || '/').split('?')[0];
  if (cleanUrl === '/favicon.ico') {
    res.writeHead(204, {'Cache-Control': 'no-store'});
    res.end();
    return;
  }

  const filePath = resolveRequestPath(req.url);
  if (!filePath) {
    sendStatus(res, 403, 'Forbidden');
    return;
  }

  fs.stat(filePath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      sendStatus(res, 404, 'Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Length': stats.size,
      'Content-Type': contentType,
    });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) {
        sendStatus(res, 500, 'Internal Server Error');
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  });
}

export async function startServer(options = {}) {
  const host = options.host || HOST;
  const port = options.port === undefined ? PORT : options.port;
  const server = http.createServer(handleRequest);
  const sockets = new Set();

  server.keepAliveTimeout = 1000;
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => {
      sockets.delete(socket);
    });
  });

  await new Promise((resolve, reject) => {
    function onError(err) {
      server.off('listening', onListening);
      reject(err);
    }
    function onListening() {
      server.off('error', onError);
      resolve();
    }
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });

  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const handle = {
    server,
    sockets,
    host,
    port: actualPort,
    baseUrl: `http://${host}:${actualPort}`,
  };

  return handle;
}

export async function stopServer(handle) {
  if (!handle || !handle.server) {
    return;
  }

  const {server, sockets} = handle;
  if (typeof server.closeIdleConnections === 'function') {
    server.closeIdleConnections();
  }

  for (const socket of sockets) {
    socket.destroy();
  }
  sockets.clear();

  await new Promise((resolve) => {
    server.close(() => {
      resolve();
    });
  });
}

export async function withServer(fn, options = {}) {
  const handle = await startServer(options);
  let stopPromise = null;

  function cleanup() {
    if (!stopPromise) {
      stopPromise = stopServer(handle);
    }
    return stopPromise;
  }

  function onSignal(signal) {
    process.exitCode = signal === 'SIGINT' ? 130 : 143;
    cleanup().catch((err) => {
      const msg = err && err.message ? err.message : String(err);
      process.stderr.write(`[server] signal cleanup warning: ${msg}\n`);
    });
  }

  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    return await fn(handle);
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    await cleanup();
  }
}
