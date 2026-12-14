const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { BrenderClient } = require('../dist/index.js');

test('real HTTP crawl submission and polling preserve authentication, payload and pages', async (t) => {
  const requests = [];
  let polls = 0;
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, path: req.url, auth: req.headers.authorization, body });
    res.setHeader('Content-Type', 'application/json');
    const result = req.method === 'POST'
      ? { id: 'local-job', status: 'pending', created_at: '2026-12-14T00:00:00Z' }
      : { id: 'local-job', url: 'https://example.invalid/docs', status: ++polls === 1 ? 'in_progress' : 'completed',
          created_at: '2026-12-14T00:00:00Z', pages: [{ url: 'https://example.invalid/docs', content: '# Local fixture',
            format: 'markdown', crawled_at: '2026-12-14T00:01:00Z', status_code: 200 }], errors: [] };
    res.end(JSON.stringify({ success: true, result }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const client = new BrenderClient({ accountId: 'local-account', apiToken: 'synthetic-only',
    baseUrl: `http://127.0.0.1:${server.address().port}/client/v4` });
  const job = await client.crawlAndWait({ url: 'https://example.invalid/docs', format: 'markdown', render: false }, 1, 5000);
  assert.equal(job.status, 'completed');
  assert.equal(polls, 2);
  assert.deepEqual(requests.map(r => [r.method, r.path, r.auth]), [
    ['POST', '/client/v4/accounts/local-account/browser-rendering/crawl', 'Bearer synthetic-only'],
    ['GET', '/client/v4/accounts/local-account/browser-rendering/crawl/local-job', 'Bearer synthetic-only'],
    ['GET', '/client/v4/accounts/local-account/browser-rendering/crawl/local-job', 'Bearer synthetic-only'],
  ]);
  assert.deepEqual(JSON.parse(requests[0].body), { url: 'https://example.invalid/docs', format: 'markdown', render: false });
  assert.ok(requests.slice(1).every(r => r.body === ''));
  assert.deepEqual(job.pages, [{ url: 'https://example.invalid/docs', title: undefined, content: '# Local fixture',
    format: 'markdown', crawledAt: '2026-12-14T00:01:00Z', statusCode: 200 }]);
  assert.deepEqual(job.errors, []);
});
