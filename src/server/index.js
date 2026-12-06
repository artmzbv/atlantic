/* eslint-env node */
// Production API для PDF. Статические файлы и TLS обслуживает Nginx.
const http = require('node:http');
const { installPdf, ROUTE } = require('./exportPdf');

const SHUTDOWN_TIMEOUT_MS = 75000;

const responseAdapter = response => {
  const adapter = {
    get destroyed() { return response.destroyed; },
    status(code) {
      response.statusCode = Number.isInteger(code) && code >= 100 && code <= 599 ? code : 500;
      return adapter;
    },
    set(name, value) { response.setHeader(name, value); return adapter; },
    end(body) {
      if (!response.destroyed && !response.writableEnded) response.end(body);
      return adapter;
    },
    json(value) {
      adapter.set('Content-Type', 'application/json; charset=utf-8');
      return adapter.end(JSON.stringify(value));
    },
    send(body) { return adapter.end(body); },
  };
  return adapter;
};

const createHandler = ({ renderPdf } = {}) => {
  const posts = new Map();
  installPdf({ post: (route, callback) => posts.set(route, callback) }, renderPdf);
  return (request, response) => {
    const adapted = responseAdapter(response);
    const fail = () => {
      if (response.destroyed || response.writableEnded) return;
      if (response.headersSent) { response.destroy(); return; }
      adapted.status(500).json({ error: 'Внутренняя ошибка PDF-сервиса.' });
    };
    try {
      const pathname = new URL(request.url, 'http://localhost').pathname;
      const allowed = pathname === '/healthz' ? 'GET' : posts.has(pathname) ? 'POST' : null;
      if (!allowed) {
        request.resume();
        adapted.status(404).json({ error: 'Не найдено.' });
        return;
      }
      if (request.method !== allowed) {
        request.resume();
        adapted.set('Allow', allowed).status(405).json({ error: 'Метод не поддерживается.' });
        return;
      }
      if (pathname === '/healthz') {
        request.resume();
        adapted.set('Cache-Control', 'no-store').json({ status: 'ok' });
        return;
      }
      // Node http не ожидает Promise обработчика, поэтому ловим его отклонение явно.
      Promise.resolve(posts.get(pathname)(request, adapted)).catch(fail);
    } catch (error) { fail(); }
  };
};

const createServer = options => {
  const server = http.createServer(createHandler(options));
  // Ограничение тела 20 MiB, Origin и параллельных экспортов выполняет installPdf.
  // Сервер даёт время на получение HTML и завершение headless-печати.
  server.requestTimeout = 90000;
  server.headersTimeout = 30000;
  server.keepAliveTimeout = 5000;
  return server;
};

const start = () => {
  const host = process.env.HOST || '127.0.0.1';
  const value = process.env.PORT || '3002';
  const port = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('PORT должен быть целым числом от 1 до 65535.');
    process.exitCode = 1;
    return;
  }
  const server = createServer();
  let stopping = false;
  const shutdown = signal => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal}: завершаем текущие PDF-запросы.`);
    const deadline = setTimeout(() => {
      console.error('Истекли 75 секунд завершения PDF-сервиса.');
      server.closeAllConnections();
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    deadline.unref();
    server.close(error => {
      clearTimeout(deadline);
      if (error) console.error(error.message);
      process.exit(error ? 1 : 0);
    });
    server.closeIdleConnections();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  server.on('error', error => {
    console.error(`PDF-сервис: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(port, host, () => console.log(`PDF-сервис слушает http://${host}:${port}${ROUTE}`));
};

if (require.main === module) start();

module.exports = { createHandler, createServer };
