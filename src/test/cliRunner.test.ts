import * as assert from 'assert';
import * as fs from 'fs/promises';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import {
  CliConfigError,
  exportRequestAsCurl,
  formatRunJunit,
  listWorkspace,
  redactText,
  runCollectionCli,
} from '../cli/cliRunner';

suite('LiteClient CLI Runner', () => {
  let server: http.Server;
  let baseUrl: string;
  let tempDir: string;

  suiteSetup(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/token' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ token: 'super-secret-token-1234' }));
        return;
      }
      if (req.url === '/me' && req.method === 'GET') {
        const auth = req.headers.authorization || '';
        if (auth === 'Bearer super-secret-token-1234') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, echo: auth }));
        } else {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false }));
        }
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });

    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to start test server');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;

    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'liteclient-cli-'));

    const collections = [
      {
        id: 'col-1',
        name: 'Sample API',
        items: [
          {
            id: 'req-1',
            name: 'Login',
            type: 'request',
            method: 'POST',
            url: `${baseUrl}/token`,
            headers: {},
            body: { mode: 'none' },
            postResponseScript: `
              const data = pm.response.json();
              pm.environment.set('apiToken', data.token);
              pm.test('got token', function () {
                pm.expect(pm.response.code).to.equal(200);
              });
            `,
          },
          {
            id: 'req-2',
            name: 'Get Me',
            type: 'request',
            method: 'GET',
            url: `${baseUrl}/me`,
            headers: {},
            body: { mode: 'none' },
            auth: { type: 'bearer', bearer: { token: '{{apiToken}}' } },
            postResponseScript: `
              pm.test('authorized', function () {
                pm.expect(pm.response.code).to.equal(200);
              });
            `,
          },
        ],
      },
    ];

    const environments = [
      {
        id: 'env-local',
        name: 'local',
        variables: [
          { id: 'v1', name: 'apiToken', initialValue: 'super-secret-token-1234', type: 'secret', enabled: true },
        ],
      },
      {
        id: 'env-prod',
        name: 'prod',
        variables: [
          { id: 'v2', name: 'apiKey', initialValue: 'prod-secret-value-9999', type: 'secret', enabled: true },
        ],
      },
    ];

    await fs.writeFile(path.join(tempDir, 'collections.json'), JSON.stringify(collections, null, 2));
    await fs.writeFile(path.join(tempDir, 'environments.json'), JSON.stringify(environments, null, 2));
  });

  suiteTeardown(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  test('listWorkspace returns collections and env names without secret values', async () => {
    const report = await listWorkspace(tempDir);
    const serialized = JSON.stringify(report);
    assert.strictEqual(report.collections.length, 1);
    assert.strictEqual(report.collections[0].requests.length, 2);
    assert.ok(!serialized.includes('super-secret-token-1234'));
    assert.ok(!serialized.includes('prod-secret-value-9999'));
  });

  test('runCollectionCli chains variables across requests and redacts secrets in body preview', async () => {
    const report = await runCollectionCli({
      dir: tempDir,
      collectionNameOrId: 'Sample API',
      envNameOrId: 'local',
      includeBody: true,
    });

    assert.strictEqual(report.summary.total, 2);
    assert.strictEqual(report.summary.passed, 2);
    assert.strictEqual(report.summary.failed, 0);
    assert.ok(report.results[1].bodyPreview?.includes('[REDACTED]'));
    assert.ok(!report.results[1].bodyPreview?.includes('super-secret-token-1234'));
  });

  test('runCollectionCli --read-only blocks POST requests', async () => {
    const report = await runCollectionCli({
      dir: tempDir,
      collectionNameOrId: 'Sample API',
      envNameOrId: 'local',
      readOnly: true,
    });

    assert.strictEqual(report.results[0].blockedByGuardrail, true);
    assert.strictEqual(report.results[0].passed, false);
    assert.strictEqual(report.results[1].passed, true);
    assert.strictEqual(report.summary.failed, 1);
  });

  test('runCollectionCli --env-allowlist rejects disallowed environments', async () => {
    await assert.rejects(
      () => runCollectionCli({
        dir: tempDir,
        collectionNameOrId: 'Sample API',
        envNameOrId: 'prod',
        envAllowlist: ['local', 'staging'],
      }),
      CliConfigError
    );
  });

  test('exportRequestAsCurl keeps {{variable}} placeholders', async () => {
    const cmd = await exportRequestAsCurl(tempDir, 'Sample API', 'Get Me');
    assert.ok(cmd.includes('Bearer {{apiToken}}'));
  });

  test('formatRunJunit emits valid XML summary and redactText masks secrets', () => {
    const redacted = redactText('token=super-secret-token-1234 Authorization: Bearer xyz', ['super-secret-token-1234']);
    assert.ok(!redacted.includes('super-secret-token-1234'));
    assert.ok(!redacted.includes('xyz'));

    const xml = formatRunJunit({
      collection: { id: 'c1', name: 'A & B' },
      readOnly: false,
      summary: { total: 1, passed: 1, failed: 0, durationMs: 120 },
      results: [{
        id: 'r1', name: 'Ping', method: 'GET', url: 'https://example.com',
        status: '200 OK', durationMs: 120, passed: true, testResults: [],
      }],
    });
    assert.ok(xml.includes('name="A &amp; B"'));
    assert.ok(xml.includes('tests="1"'));
  });
});
