/** @jest-environment node */
const http = require('node:http');
const { PassThrough, Writable } = require('node:stream');
const { createHandler, createServer } = require('./index');

const PDF = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x00, 0x80, 0xff]);
const PAYLOAD = { html: '<!doctype html><html><head></head><body>Текст</body></html>', width: 1280, height: 720 };
let handler;
let render;
let releasePending;
let streams;

beforeEach(() => {
  releasePending = [];
  streams = [];
  render = jest.fn(async () => PDF);
  handler = createHandler({ renderPdf: render });
});

afterEach(async () => {
  releasePending.forEach(resolve => resolve(PDF));
  await new Promise(resolve => setImmediate(resolve));
  streams.forEach(stream => stream.destroy());
});

// Прямой HTTP-контракт на потоках: sandbox запрещает connect к localhost.
const request = (body, { method = 'POST', path = '/__export-pdf', headers = {}, address = '127.0.0.1' } = {}) =>
  new Promise((resolve, reject) => {
    const req = new PassThrough();
    req.method = method;
    req.url = path;
    req.socket = { remoteAddress: address };
    req.headers = Object.fromEntries(Object.entries({ 'Content-Type': 'application/json', Host: '127.0.0.1:3002', ...headers })
      .map(([name, value]) => [name.toLowerCase(), value]));
    const chunks = [];
    const responseHeaders = {};
    const res = new Writable({ write(chunk, encoding, callback) { res.headersSent = true; chunks.push(Buffer.from(chunk)); callback(); } });
    res.statusCode = 200;
    res.headersSent = false;
    res.setHeader = (name, value) => {
      if (res.headersSent) throw new Error('Headers already sent');
      responseHeaders[name.toLowerCase()] = value;
    };
    streams.push(req, res);
    req.on('error', reject);
    res.on('error', reject);
    res.on('finish', () => resolve({ status: res.statusCode, headers: responseHeaders, body: Buffer.concat(chunks), drained: req.readableFlowing }));
    handler(req, res);
    req.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  });

test('createServer supplies an HTTP server with finite request and connection timeouts', () => {
  const server = createServer({ renderPdf: render });
  expect(server).toBeInstanceOf(http.Server);
  expect(server.requestTimeout).toBe(90000);
  expect(server.headersTimeout).toBe(30000);
  expect(server.keepAliveTimeout).toBe(5000);
  expect(render).not.toHaveBeenCalled();
});

test('health check is independent of Chromium and unknown paths never serve static files', async () => {
  const health = await request(undefined, { method: 'GET', path: '/healthz' });
  expect(health.status).toBe(200);
  expect(health.headers['content-type']).toBe('application/json; charset=utf-8');
  expect(health.headers['cache-control']).toBe('no-store');
  expect(JSON.parse(health.body)).toEqual({ status: 'ok' });
  for (const path of ['/', '/index.html', '/static/js/main.js', '/healthz-extra', '/__export-pdf/extra']) {
    expect((await request(undefined, { method: 'GET', path })).status).toBe(404);
  }
  expect(render).not.toHaveBeenCalled();
});

test('known paths reject unsupported methods with an accurate Allow header', async () => {
  const health = await request({}, { path: '/healthz' });
  expect(health.status).toBe(405);
  expect(health.headers.allow).toBe('GET');
  const pdf = await request(undefined, { method: 'GET' });
  expect(pdf.status).toBe(405);
  expect(pdf.headers.allow).toBe('POST');
  expect((await request(undefined, { method: 'OPTIONS' })).status).toBe(405);
  expect(render).not.toHaveBeenCalled();
});

test('PDF responses preserve binary bytes and the existing download headers', async () => {
  const result = await request(PAYLOAD);
  expect(result.status).toBe(200);
  expect(result.body).toEqual(PDF);
  expect(result.headers['content-type']).toBe('application/pdf');
  expect(result.headers['content-disposition']).toBe('attachment; filename="brief.pdf"');
  expect(result.headers['cache-control']).toBe('no-store');
  expect(render).toHaveBeenCalledTimes(1);
  expect(render).toHaveBeenCalledWith(PAYLOAD);
});

test('same-origin requests forwarded by the loopback Nginx proxy keep the original Host', async () => {
  const result = await request(PAYLOAD, { headers: { Host: 'atlas.company.example', Origin: 'https://atlas.company.example',
    'Sec-Fetch-Site': 'same-origin' } });
  expect(result.status).toBe(200);
  expect(result.body).toEqual(PDF);
});

test.each([
  { Origin: 'https://foreign.example' },
  { Origin: 'not a URL' },
  { 'Sec-Fetch-Site': 'cross-site' },
  { 'Sec-Fetch-Site': 'same-site' },
  { 'Content-Type': 'text/plain' },
])('existing own-page guards reject %j before rendering', async headers => {
  expect((await request(PAYLOAD, { headers })).status).toBe(403);
  expect(render).not.toHaveBeenCalled();
});

test('direct non-loopback callers cannot bypass the existing socket guard with proxy headers', async () => {
  const result = await request(PAYLOAD, { address: '203.0.113.20', headers: {
    Host: 'atlas.company.example', Origin: 'https://atlas.company.example',
    'Sec-Fetch-Site': 'same-origin', 'X-Forwarded-For': '127.0.0.1',
  } });
  expect(result.status).toBe(403);
  expect(render).not.toHaveBeenCalled();
});

test('malformed JSON and invalid PDF dimensions return 400 without invoking the renderer', async () => {
  const invalidJson = await request('{invalid');
  expect(invalidJson.status).toBe(400);
  expect(JSON.parse(invalidJson.body).error).toBe('Некорректные данные PDF.');
  for (const body of [null, [], { ...PAYLOAD, width: 99 }, { ...PAYLOAD, height: 5001 },
    { ...PAYLOAD, html: '' }, { ...PAYLOAD, html: null }]) {
    expect((await request(body)).status).toBe(400);
  }
  expect(render).not.toHaveBeenCalled();
  expect((await request({ ...PAYLOAD, width: 100, height: 5000 })).status).toBe(200);
});

test('the existing wire-size guard returns 413 before JSON parsing or PDF rendering', async () => {
  const result = await request(' '.repeat(20 * 1024 * 1024 + 1));
  expect(result.status).toBe(413);
  expect(JSON.parse(result.body).error).toBe('PDF слишком большой для экспорта.');
  expect(render).not.toHaveBeenCalled();
});

test('renderer rejection is handled and releases the export slot for the next request', async () => {
  render.mockRejectedValueOnce(new Error('Browser failed'));
  const failed = await request(PAYLOAD);
  expect(failed.status).toBe(500);
  expect(JSON.parse(failed.body)).toEqual({ error: 'Browser failed' });
  expect((await request(PAYLOAD)).status).toBe(200);
});

test('at most two renders run together and a completed render releases capacity', async () => {
  let started;
  const twoStarted = new Promise(resolve => { started = resolve; });
  render.mockImplementation(() => new Promise(resolve => {
    releasePending.push(resolve);
    if (releasePending.length === 2) started();
  }));
  const first = request(PAYLOAD);
  const second = request(PAYLOAD);
  await twoStarted;
  const busy = await request(PAYLOAD);
  expect(busy.status).toBe(429);
  expect(JSON.parse(busy.body).error).toContain('Экспорт занят');
  expect(render).toHaveBeenCalledTimes(2);
  releasePending.forEach(resolve => resolve(PDF));
  expect((await first).status).toBe(200);
  expect((await second).status).toBe(200);
  render.mockResolvedValue(PDF);
  expect((await request(PAYLOAD)).status).toBe(200);
});

test('rejected routes and guards resume the request stream instead of leaving unread bodies blocked', async () => {
  const method = await request('x'.repeat(65536), { method: 'PUT' });
  expect(method.status).toBe(405);
  expect(method.drained).toBe(true);
  const missing = await request('x'.repeat(65536), { path: '/missing' });
  expect(missing.status).toBe(404);
  expect(missing.drained).toBe(true);
  const foreign = await request('x'.repeat(65536), { headers: { Origin: 'https://foreign.example' } });
  expect(foreign.status).toBe(403);
  expect(foreign.drained).toBe(true);
  expect((await request(PAYLOAD)).status).toBe(200);
});
