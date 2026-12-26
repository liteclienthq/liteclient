import * as assert from 'assert';
import * as fs from 'fs/promises';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { handleMcpMessage } from '../mcp/mcpServer';

suite('LiteClient MCP Server', () => {
  let server: http.Server;
  let baseUrl: string;
  let tempDir: string;

  suiteSetup(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/health' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.url === '/items' && req.method === 'POST') {
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ created: true }));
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

    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'liteclient-mcp-'));
    await fs.writeFile(
      path.join(tempDir, 'collections.json'),
      JSON.stringify([
        {
          id: 'col-1',
          name: 'Sample API',
          items: [
            {
              id: 'req-get',
              name: 'Health Check',
              type: 'request',
              method: 'GET',
              url: `${baseUrl}/health`,
              headers: {},
              body: { mode: 'none' },
              auth: { type: 'bearer', bearer: { token: '{{apiKey}}' } },
            },
            {
              id: 'req-post',
              name: 'Create Item',
              type: 'request',
              method: 'POST',
              url: `${baseUrl}/items`,
              headers: { 'Content-Type': 'application/json' },
              body: { mode: 'raw', rawType: 'json', value: '{"name":"x"}' },
            },
          ],
        },
      ])
    );
    await fs.writeFile(
      path.join(tempDir, 'environments.json'),
      JSON.stringify([
        {
          id: 'env-local',
          name: 'local',
          variables: [
            { id: 'v1', name: 'apiKey', initialValue: 'secret-token-9876', type: 'secret', enabled: true },
          ],
        },
        {
          id: 'env-prod',
          name: 'prod',
          variables: [
            { id: 'v2', name: 'apiKey', initialValue: 'prod-secret-5555', type: 'secret', enabled: true },
          ],
        },
      ])
    );
  });

  suiteTeardown(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  test('responds to initialize and lists 4 compact tools', async () => {
    const initResp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05' },
    });
    assert.ok(initResp && initResp.result);
    assert.strictEqual((initResp!.result as any).serverInfo.name, 'liteclient-mcp');

    const listResp = await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const tools = (listResp!.result as any).tools;
    assert.strictEqual(tools.length, 4);
    assert.deepStrictEqual(
      tools.map((t: any) => t.name),
      ['liteclient_list', 'liteclient_run_collection', 'liteclient_run_request', 'liteclient_export_curl']
    );
  });

  test('ignores notifications/initialized', async () => {
    const resp = await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.strictEqual(resp, null);
  });

  test('liteclient_list never leaks secret values', async () => {
    const resp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'liteclient_list', arguments: { dir: tempDir } },
    });
    const text = (resp!.result as any).content[0].text as string;
    assert.ok(text.includes('Sample API'));
    assert.ok(!text.includes('secret-token-9876'));
    assert.ok(!text.includes('prod-secret-5555'));
  });

  test('liteclient_export_curl keeps {{apiKey}} unexpanded', async () => {
    const resp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'liteclient_export_curl',
        arguments: { dir: tempDir, collection: 'Sample API', request: 'Health Check' },
      },
    });
    const text = (resp!.result as any).content[0].text as string;
    assert.ok(text.includes('Authorization: Bearer {{apiKey}}'));
    assert.ok(!text.includes('secret-token-9876'));
  });

  test('liteclient_run_collection defaults to readOnly: true', async () => {
    const resp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'liteclient_run_collection',
        arguments: { dir: tempDir, collection: 'Sample API', env: 'local' },
      },
    });
    const result = resp!.result as any;
    assert.strictEqual(result.isError, true);
    const report = JSON.parse(result.content[0].text);
    assert.strictEqual(report.readOnly, true);
    assert.strictEqual(report.summary.passed, 1);
    assert.strictEqual(report.summary.failed, 1);
    assert.strictEqual(report.results[1].blockedByGuardrail, true);
  });

  test('liteclient_run_request allows POST only when readOnly: false and respects envAllowlist', async () => {
    const blocked = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'liteclient_run_request',
        arguments: {
          dir: tempDir,
          collection: 'Sample API',
          request: 'Create Item',
          env: 'prod',
          envAllowlist: ['local'],
          readOnly: false,
        },
      },
    });
    assert.strictEqual((blocked!.result as any).isError, true);
    assert.ok((blocked!.result as any).content[0].text.includes('blocked by --env-allowlist'));

    const allowed = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'liteclient_run_request',
        arguments: {
          dir: tempDir,
          collection: 'Sample API',
          request: 'Create Item',
          env: 'local',
          envAllowlist: ['local'],
          readOnly: false,
        },
      },
    });
    const result = allowed!.result as any;
    assert.strictEqual(result.isError, undefined);
    const report = JSON.parse(result.content[0].text);
    assert.strictEqual(report.summary.passed, 1);
  });

  test('returns JSON-RPC error for unknown method or tool', async () => {
    const badMethod = await handleMcpMessage({ jsonrpc: '2.0', id: 8, method: 'unknown/method' });
    assert.strictEqual(badMethod!.error?.code, -32601);

    const badTool = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'does_not_exist', arguments: {} },
    });
    assert.strictEqual(badTool!.error?.code, -32602);
  });
});
