/// <reference types="mocha" />

import * as assert from 'assert';
import { createServer, IncomingMessage, Server, ServerResponse } from 'http';
import { AddressInfo } from 'net';
import { gzipSync } from 'zlib';
import { HttpRequestService } from '../extension/services/httpRequestService';

async function withServer(
    handler: (req: IncomingMessage, res: ServerResponse) => void,
    fn: (baseUrl: string) => Promise<void>
): Promise<void> {
    const server: Server = createServer(handler);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        const { port } = server.address() as AddressInfo;
        await fn(`http://127.0.0.1:${port}`);
    } finally {
        await new Promise<void>((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
        });
    }
}

suite('HttpRequestService safety', () => {
    test('strips Authorization and Cookie headers on cross-origin redirect', async () => {
        let targetHeaders: Record<string, string | string[] | undefined> = {};

        await withServer(
            (req, res) => {
                targetHeaders = req.headers;
                res.end('ok');
            },
            async (targetUrl) => {
                await withServer(
                    (_req, res) => {
                        res.writeHead(302, {
                            Location: `${targetUrl}/dest`,
                            'Set-Cookie': 'session=secret; Path=/'
                        });
                        res.end();
                    },
                    async (sourceUrl) => {
                        const result = await HttpRequestService.sendRequest({
                            method: 'GET',
                            url: `${sourceUrl}/start`,
                            headers: {
                                Authorization: 'Bearer top-secret',
                                Cookie: 'existing=1'
                            }
                        });

                        assert.strictEqual(result.isError, false);
                        assert.strictEqual(result.body, 'ok');
                        assert.strictEqual(targetHeaders['authorization'], undefined);
                        assert.strictEqual(targetHeaders['cookie'], undefined);
                    }
                );
            }
        );
    });

    test('forwards Set-Cookie on same-origin redirect', async () => {
        let finalCookie: string | undefined;

        await withServer(
            (req, res) => {
                if (req.url === '/start') {
                    res.writeHead(302, {
                        Location: '/final',
                        'Set-Cookie': 'hop=1; Path=/'
                    });
                    res.end();
                    return;
                }
                finalCookie = req.headers.cookie;
                res.end('done');
            },
            async (baseUrl) => {
                const result = await HttpRequestService.sendRequest({
                    method: 'GET',
                    url: `${baseUrl}/start`
                });

                assert.strictEqual(result.isError, false);
                assert.strictEqual(result.body, 'done');
                assert.strictEqual(finalCookie, 'hop=1');
            }
        );
    });

    test('rejects unsupported redirect protocol', async () => {
        await withServer(
            (_req, res) => {
                res.writeHead(302, { Location: 'file:///etc/passwd' });
                res.end();
            },
            async (baseUrl) => {
                const result = await HttpRequestService.sendRequest({
                    method: 'GET',
                    url: `${baseUrl}/start`
                });

                assert.strictEqual(result.isError, true);
                assert.strictEqual(result.errorType, 'invalid_url');
                assert.strictEqual(result.status, 'Invalid Redirect');
            }
        );
    });

    test('preserves lowercase content-type header without adding duplicate', async () => {
        let receivedContentType: string | string[] | undefined;

        await withServer(
            (req, res) => {
                receivedContentType = req.headers['content-type'];
                res.end('ok');
            },
            async (baseUrl) => {
                const result = await HttpRequestService.sendRequest({
                    method: 'POST',
                    url: `${baseUrl}/echo`,
                    headers: { 'content-type': 'application/vnd.custom+json' },
                    body: { mode: 'raw', rawType: 'json', value: '{"a":1}' }
                });

                assert.strictEqual(result.isError, false);
                assert.strictEqual(receivedContentType, 'application/vnd.custom+json');
            }
        );
    });

    test('switches POST to GET and removes Content-Type on 303 redirect', async () => {
        let finalMethod: string | undefined;
        let finalContentType: string | string[] | undefined;

        await withServer(
            (req, res) => {
                if (req.url === '/submit') {
                    res.writeHead(303, { Location: '/result' });
                    res.end();
                    return;
                }
                finalMethod = req.method;
                finalContentType = req.headers['content-type'];
                res.end('redirected');
            },
            async (baseUrl) => {
                const result = await HttpRequestService.sendRequest({
                    method: 'POST',
                    url: `${baseUrl}/submit`,
                    headers: { 'Content-Type': 'application/json' },
                    body: { mode: 'raw', rawType: 'json', value: '{"a":1}' }
                });

                assert.strictEqual(result.isError, false);
                assert.strictEqual(finalMethod, 'GET');
                assert.strictEqual(finalContentType, undefined);
            }
        );
    });

    test('enforces timeout while streaming response body', async () => {
        await withServer(
            (_req, res) => {
                res.writeHead(200, { 'Content-Type': 'text/plain' });
                res.write('partial');
                // Intentionally leave response open to trigger timeout during body read
                const timer = setTimeout(() => res.end('late'), 2000);
                res.on('close', () => clearTimeout(timer));
            },
            async (baseUrl) => {
                const result = await HttpRequestService.sendRequest(
                    { method: 'GET', url: `${baseUrl}/slow-body` },
                    {},
                    { timeout: 150 }
                );

                assert.strictEqual(result.isError, true);
                assert.strictEqual(result.errorType, 'timeout');
            }
        );
    });

    test('cancels an in-flight request via external AbortSignal', async () => {
        await withServer(
            (_req, res) => {
                const timer = setTimeout(() => res.end('late'), 2000);
                res.on('close', () => clearTimeout(timer));
            },
            async (baseUrl) => {
                const controller = new AbortController();
                setTimeout(() => controller.abort(), 100);

                const result = await HttpRequestService.sendRequest(
                    { method: 'GET', url: `${baseUrl}/cancel-me` },
                    {},
                    { signal: controller.signal, timeout: 5000 }
                );

                assert.strictEqual(result.isError, true);
                assert.strictEqual(result.errorType, 'cancelled');
                assert.strictEqual(result.status, 'Cancelled');
            }
        );
    });

    test('decompresses gzip response body', async () => {
        const payload = JSON.stringify({ hello: 'compressed' });
        const compressed = gzipSync(Buffer.from(payload, 'utf8'));

        await withServer(
            (_req, res) => {
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Content-Encoding': 'gzip',
                    'Content-Length': String(compressed.byteLength)
                });
                res.end(compressed);
            },
            async (baseUrl) => {
                const result = await HttpRequestService.sendRequest({
                    method: 'GET',
                    url: `${baseUrl}/gzip`
                });

                assert.strictEqual(result.isError, false);
                assert.strictEqual(result.body, payload);
            }
        );
    });
});
