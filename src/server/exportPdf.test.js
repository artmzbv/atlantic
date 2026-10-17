/** @jest-environment node */
const http = require('http');
const express = require('express');
const { installPdf, ROUTE } = require('./exportPdf');

let server;
let render;
beforeEach(async () => {
  const app = express();
  render = jest.fn(async () => Buffer.from('%PDF-1.7\n'));
  installPdf(app, render);
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
});
afterEach(async () => { await new Promise((resolve) => server.close(resolve)); });

const request = (data, headers = {}) => new Promise((resolve, reject) => {
  const req = http.request({
    hostname: '127.0.0.1', port: server.address().port, path: ROUTE, method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
  }, (res) => {
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
  });
  req.on('error', reject);
  req.end(JSON.stringify(data));
});
const payload = { html: '<!doctype html><html><head></head><body>Text</body></html>', width: 1280, height: 720 };

test('returns PDF bytes with download headers', async () => {
  const response = await request(payload);
  expect(response.status).toBe(200);
  expect(response.headers['content-type']).toContain('application/pdf');
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.body.startsWith('%PDF')).toBe(true);
  expect(render).toHaveBeenCalledWith(payload);
});
test('rejects foreign pages and invalid dimensions before launching the browser', async () => {
  expect((await request(payload, { Origin: 'https://example.com' })).status).toBe(403);
  expect((await request({ ...payload, width: -1 })).status).toBe(400);
  expect((await request({ ...payload, html: null })).status).toBe(400);
  expect(render).not.toHaveBeenCalled();
});
test('reports render errors and allows the next export', async () => {
  render.mockRejectedValueOnce(new Error('Browser failed'));
  const failed = await request(payload);
  expect(failed.status).toBe(500);
  expect(JSON.parse(failed.body).error).toBe('Browser failed');
  expect((await request(payload)).status).toBe(200);
});
