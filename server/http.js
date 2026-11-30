/**
 * HTTP Server — static file serving for the frontend
 */

const http = require('http');
const path = require('path');
const fs = require('fs');
const { requestAddress } = require('./requestOrigin');

const STATIC_DIR = path.resolve(__dirname, '..', 'public');
const THREE_DIR = path.resolve(__dirname, '..', 'node_modules', 'three');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
};

let companion = null;
let registration = { mode: 'password' };
let registrationCooldown;
const httpServer = http.createServer((req, res) => {
  if (companion?.(req, res)) return;
  let url = req.url.split('?')[0];
  if (url === '/api/registration' && req.method === 'GET') {
    const retryAfterMs = registrationCooldown?.(requestAddress(req));
    res.writeHead(200, { 'Content-Type': MIME_TYPES['.json'], 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ...registration, ...(retryAfterMs > 0 ? { retryAfterMs } : {}) }));
    return;
  }
  if (url === '/') url = '/index.html';

  let filePath;
  let rootDir = STATIC_DIR;
  if (url.startsWith('/vendor/three/')) {
    rootDir = THREE_DIR;
    filePath = path.resolve(THREE_DIR, url.slice('/vendor/three/'.length));
  } else {
    filePath = path.resolve(STATIC_DIR, url.slice(1));
  }
  if (filePath !== rootDir && !filePath.startsWith(rootDir + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
});

function mountCompanion(handler) {
  companion = handler;
}

function setRegistrationMode({ mode, origin }, cooldown) {
  registration = { mode, ...(origin ? { origin } : {}) };
  registrationCooldown = cooldown;
}

module.exports = { httpServer, STATIC_DIR, mountCompanion, setRegistrationMode };
