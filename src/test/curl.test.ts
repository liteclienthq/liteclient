import * as assert from 'assert';
import { generateCurl, parseCurl } from '../shared/curl';

suite('cURL Generator', () => {
    test('generates simple GET command without redundant -X GET', () => {
        const result = generateCurl({
            method: 'GET',
            url: 'https://api.example.com/users',
        });

        assert.strictEqual(result, "curl 'https://api.example.com/users'");
    });

    test('generates POST command with headers and raw JSON body', () => {
        const result = generateCurl({
            method: 'POST',
            url: 'https://api.example.com/users',
            headers: { 'Content-Type': 'application/json' },
            body: { mode: 'raw', rawType: 'json', value: '{"name":"Alice"}' },
        });

        assert.strictEqual(
            result,
            [
                'curl -X POST',
                "'https://api.example.com/users'",
                "-H 'Content-Type: application/json'",
                `--data-raw '{"name":"Alice"}'`,
            ].join(' \\\n  ')
        );
    });

    test('escapes single quotes safely for POSIX shells', () => {
        const result = generateCurl({
            method: 'POST',
            url: 'https://api.example.com/note',
            body: { mode: 'raw', rawType: 'text', value: "it's ok" },
        });

        assert.ok(result.includes(`--data-raw 'it'\\''s ok'`));
    });

    test('applies bearer, basic, and apikey auth', () => {
        const bearer = generateCurl({
            method: 'GET',
            url: 'https://api.example.com/me',
            auth: { type: 'bearer', bearer: { token: '{{token}}' } },
        });
        assert.ok(bearer.includes(`-H 'Authorization: Bearer {{token}}'`));

        const basic = generateCurl({
            method: 'GET',
            url: 'https://api.example.com/me',
            auth: { type: 'basic', basic: { username: 'admin', password: 'secret' } },
        });
        assert.ok(basic.includes(`-u 'admin:secret'`));

        const apiKeyHeader = generateCurl({
            method: 'GET',
            url: 'https://api.example.com/me',
            auth: { type: 'apikey', apikey: { key: 'x-api-key', value: 'abc', addTo: 'header' } },
        });
        assert.ok(apiKeyHeader.includes(`-H 'x-api-key: abc'`));

        const apiKeyQuery = generateCurl({
            method: 'GET',
            url: 'https://api.example.com/me?foo=1',
            auth: { type: 'apikey', apikey: { key: 'api_key', value: 'abc', addTo: 'query' } },
        });
        assert.ok(apiKeyQuery.includes(`'https://api.example.com/me?foo=1&api_key=abc'`));
    });

    test('does not override explicit Authorization header with auth config', () => {
        const result = generateCurl({
            method: 'GET',
            url: 'https://api.example.com/me',
            headers: { authorization: 'Custom 123' },
            auth: { type: 'bearer', bearer: { token: 'ignored' } },
        });

        assert.ok(result.includes(`-H 'authorization: Custom 123'`));
        assert.ok(!result.includes('ignored'));
    });

    test('serializes active urlencoded and form-data rows only', () => {
        const urlencoded = generateCurl({
            method: 'POST',
            url: 'https://api.example.com/form',
            body: {
                mode: 'x-www-form-urlencoded',
                rows: [
                    { id: '1', key: 'a', value: '1', active: true },
                    { id: '2', key: 'b', value: '2', active: false },
                ],
            },
        });
        assert.ok(urlencoded.includes(`--data-urlencode 'a=1'`));
        assert.ok(!urlencoded.includes('b=2'));

        const formData = generateCurl({
            method: 'POST',
            url: 'https://api.example.com/upload',
            body: {
                mode: 'form-data',
                rows: [
                    { id: '1', key: 'name', type: 'text', value: 'report', active: true },
                    { id: '2', key: 'file', type: 'file', value: 'doc.pdf', active: true, file: { name: 'doc.pdf', size: 10, type: 'application/pdf', data: '' } },
                    { id: '3', key: 'skip', type: 'text', value: 'nope', active: false },
                ],
            },
        });
        assert.ok(formData.includes(`-F 'name=report'`));
        assert.ok(formData.includes(`-F 'file=@doc.pdf'`));
        assert.ok(!formData.includes('skip=nope'));
    });

    test('parseCurl parses multiline POST JSON with bearer auth and escaped quotes', () => {
        const parsed = parseCurl(`curl -X POST \\
  'https://api.example.com/posts' \\
  -H 'Content-Type: application/json' \\
  -H 'Authorization: Bearer my-token' \\
  --data-raw '{"title":"it'\\''s working"}'`);

        assert.ok(parsed);
        assert.strictEqual(parsed.method, 'POST');
        assert.strictEqual(parsed.url, 'https://api.example.com/posts');
        assert.strictEqual(parsed.headers['Content-Type'], 'application/json');
        assert.deepStrictEqual(parsed.auth, { type: 'bearer', bearer: { token: 'my-token' } });
        assert.deepStrictEqual(parsed.body, {
            mode: 'raw',
            rawType: 'json',
            value: `{"title":"it's working"}`,
        });
    });

    test('parseCurl infers POST when body is provided without -X and respects -G', () => {
        const post = parseCurl(`curl https://api.example.com/items -d '{"ok":true}'`);
        assert.ok(post);
        assert.strictEqual(post.method, 'POST');
        assert.strictEqual(post.body.mode, 'raw');

        const get = parseCurl(`curl -G https://api.example.com/search --data-urlencode 'q=hello world'`);
        assert.ok(get);
        assert.strictEqual(get.method, 'GET');
        assert.strictEqual(get.body.mode, 'x-www-form-urlencoded');
    });

    test('parseCurl parses basic auth and form-data fields', () => {
        const parsed = parseCurl(`curl -u admin:secret -F 'name=report' -F 'file=@doc.pdf' https://api.example.com/upload`);
        assert.ok(parsed);
        assert.deepStrictEqual(parsed.auth, { type: 'basic', basic: { username: 'admin', password: 'secret' } });
        assert.strictEqual(parsed.body.mode, 'form-data');
        if (parsed.body.mode === 'form-data') {
            assert.strictEqual(parsed.body.rows.length, 2);
            assert.strictEqual(parsed.body.rows[0].type, 'text');
            assert.strictEqual(parsed.body.rows[1].type, 'file');
            assert.strictEqual(parsed.body.rows[1].value, 'doc.pdf');
        }
    });

    test('parseCurl returns null for normal URLs', () => {
        assert.strictEqual(parseCurl('https://api.example.com/users'), null);
        assert.strictEqual(parseCurl('curl'), null);
    });
});
