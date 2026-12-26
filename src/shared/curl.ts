import type { AuthConfig, RequestBody } from './models';

export interface CurlRequestInput {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: RequestBody;
    auth?: AuthConfig;
}

/**
 * Safely single-quote a string for POSIX shells (bash, zsh, sh).
 */
function shellQuote(value: string): string {
    return `'${value.replace(/'/g, `'\\''`)}'`;
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
    const target = name.toLowerCase();
    return Object.keys(headers).some(k => k.toLowerCase() === target);
}

/**
 * Append a query parameter without re-encoding existing {{variable}} placeholders.
 */
function appendQueryParam(url: string, key: string, value: string): string {
    const hashIndex = url.indexOf('#');
    const base = hashIndex === -1 ? url : url.slice(0, hashIndex);
    const hash = hashIndex === -1 ? '' : url.slice(hashIndex);
    const sep = base.includes('?') ? (base.endsWith('?') || base.endsWith('&') ? '' : '&') : '?';
    return `${base}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}${hash}`;
}

/**
 * Generate a copy-pasteable POSIX cURL command from a LiteClient request.
 * Preserves {{variable}} placeholders so secrets are not accidentally leaked.
 */
export function generateCurl(request: CurlRequestInput): string {
    const method = (request.method || 'GET').toUpperCase();
    const headers: Record<string, string> = { ...(request.headers || {}) };
    let url = (request.url || '').trim();
    const auth = request.auth;

    const parts: string[] = [];
    const hasBody = Boolean(
        request.body &&
        (
            (request.body.mode === 'raw' && request.body.value.length > 0) ||
            (request.body.mode === 'x-www-form-urlencoded' && request.body.rows.some(r => r.active && r.key)) ||
            (request.body.mode === 'form-data' && request.body.rows.some(r => r.active && r.key))
        )
    );

    parts.push(method !== 'GET' || hasBody ? `curl -X ${method}` : 'curl');

    // Auth handling
    if (auth?.type === 'bearer' && auth.bearer?.token && !hasHeader(headers, 'authorization')) {
        headers['Authorization'] = `Bearer ${auth.bearer.token}`;
    } else if (auth?.type === 'basic' && auth.basic && !hasHeader(headers, 'authorization')) {
        parts.push(`-u ${shellQuote(`${auth.basic.username}:${auth.basic.password}`)}`);
    } else if (auth?.type === 'apikey' && auth.apikey?.key) {
        if (auth.apikey.addTo === 'header' && !hasHeader(headers, auth.apikey.key)) {
            headers[auth.apikey.key] = auth.apikey.value;
        } else if (auth.apikey.addTo === 'query') {
            url = appendQueryParam(url, auth.apikey.key, auth.apikey.value);
        }
    }

    parts.push(shellQuote(url));

    for (const [key, value] of Object.entries(headers)) {
        if (key) {
            parts.push(`-H ${shellQuote(`${key}: ${value}`)}`);
        }
    }

    const body = request.body;
    if (body) {
        if (body.mode === 'raw' && body.value.length > 0) {
            parts.push(`--data-raw ${shellQuote(body.value)}`);
        } else if (body.mode === 'x-www-form-urlencoded') {
            for (const row of body.rows) {
                if (row.active && row.key) {
                    parts.push(`--data-urlencode ${shellQuote(`${row.key}=${row.value}`)}`);
                }
            }
        } else if (body.mode === 'form-data') {
            for (const row of body.rows) {
                if (!row.active || !row.key) {
                    continue;
                }
                if (row.type === 'file') {
                    const fileName = row.file?.name || row.value || 'file';
                    parts.push(`-F ${shellQuote(`${row.key}=@${fileName}`)}`);
                } else {
                    parts.push(`-F ${shellQuote(`${row.key}=${row.value}`)}`);
                }
            }
        }
    }

    if (parts.length <= 2) {
        return parts.join(' ');
    }

    return parts.join(' \\\n  ');
}

export interface ParsedCurlRequest {
    method: string;
    url: string;
    headers: Record<string, string>;
    body: RequestBody;
    auth?: AuthConfig;
}

/**
 * Tokenize a shell command string handling single quotes, double quotes,
 * backslash escapes, and multiline backslash-newline continuations.
 */
function tokenizeShellCommand(input: string): string[] {
    const normalized = input.replace(/\\\r?\n/g, ' ').trim();
    const tokens: string[] = [];
    let current = '';
    let quote: "'" | '"' | null = null;
    let hasToken = false;

    for (let i = 0; i < normalized.length; i++) {
        const ch = normalized[i];

        if (quote === "'") {
            if (ch === "'") {
                quote = null;
            } else {
                current += ch;
            }
            continue;
        }

        if (quote === '"') {
            if (ch === '\\' && i + 1 < normalized.length) {
                const next = normalized[i + 1];
                if (next === '"' || next === '\\' || next === '$' || next === '`') {
                    current += next;
                    i++;
                    continue;
                }
            }
            if (ch === '"') {
                quote = null;
            } else {
                current += ch;
            }
            continue;
        }

        if (ch === "'" || ch === '"') {
            quote = ch;
            hasToken = true;
            continue;
        }

        if (ch === '\\' && i + 1 < normalized.length) {
            current += normalized[i + 1];
            hasToken = true;
            i++;
            continue;
        }

        if (/\s/.test(ch)) {
            if (hasToken) {
                tokens.push(current);
                current = '';
                hasToken = false;
            }
            continue;
        }

        current += ch;
        hasToken = true;
    }

    if (hasToken) {
        tokens.push(current);
    }

    return tokens;
}

function detectRawType(contentType: string, value: string): 'json' | 'html' | 'xml' | 'text' {
    const lower = contentType.toLowerCase();
    if (lower.includes('json')) {
        return 'json';
    }
    if (lower.includes('html')) {
        return 'html';
    }
    if (lower.includes('xml')) {
        return 'xml';
    }
    const trimmed = value.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
            JSON.parse(trimmed);
            return 'json';
        } catch {
            return 'text';
        }
    }
    return 'text';
}

/**
 * Parse a cURL command into a LiteClient request object.
 * Returns null if the input does not look like a cURL command with a URL.
 */
export function parseCurl(input: string): ParsedCurlRequest | null {
    const trimmed = (input || '').trim();
    if (!/^curl(\s|$)/i.test(trimmed)) {
        return null;
    }

    const tokens = tokenizeShellCommand(trimmed);
    if (tokens.length < 2 || tokens[0].toLowerCase() !== 'curl') {
        return null;
    }

    let explicitMethod: string | undefined;
    let forceGet = false;
    let url = '';
    const headers: Record<string, string> = {};
    let auth: AuthConfig | undefined;
    const rawDataParts: string[] = [];
    const urlEncodedRows: Array<{ id: string; key: string; value: string; active: boolean }> = [];
    const formDataRows: Array<{ id: string; key: string; type: 'text' | 'file'; value: string; active: boolean }> = [];

    const readValue = (idx: number, token: string): [string | undefined, number] => {
        const eqIdx = token.indexOf('=');
        if (eqIdx !== -1) {
            return [token.slice(eqIdx + 1), idx];
        }
        return [tokens[idx + 1], idx + 1];
    };

    for (let i = 1; i < tokens.length; i++) {
        const token = tokens[i];

        if (token === '-X' || token === '--request' || token.startsWith('--request=')) {
            const [val, nextIdx] = readValue(i, token);
            i = nextIdx;
            if (val) {
                explicitMethod = val.toUpperCase();
            }
        } else if (token === '-G' || token === '--get') {
            forceGet = true;
        } else if (token === '--url' || token.startsWith('--url=')) {
            const [val, nextIdx] = readValue(i, token);
            i = nextIdx;
            if (val) {
                url = val;
            }
        } else if (token === '-H' || token === '--header' || token.startsWith('--header=')) {
            const [val, nextIdx] = readValue(i, token);
            i = nextIdx;
            if (val) {
                const colonIdx = val.indexOf(':');
                if (colonIdx > 0) {
                    const key = val.slice(0, colonIdx).trim();
                    const headerVal = val.slice(colonIdx + 1).trim();
                    if (key.toLowerCase() === 'authorization' && /^bearer\s+/i.test(headerVal)) {
                        auth = { type: 'bearer', bearer: { token: headerVal.replace(/^bearer\s+/i, '').trim() } };
                    } else {
                        headers[key] = headerVal;
                    }
                }
            }
        } else if (token === '-u' || token === '--user' || token.startsWith('--user=')) {
            const [val, nextIdx] = readValue(i, token);
            i = nextIdx;
            if (val !== undefined) {
                const colonIdx = val.indexOf(':');
                auth = {
                    type: 'basic',
                    basic: {
                        username: colonIdx === -1 ? val : val.slice(0, colonIdx),
                        password: colonIdx === -1 ? '' : val.slice(colonIdx + 1),
                    },
                };
            }
        } else if (
            token === '-d' ||
            token === '--data' ||
            token === '--data-raw' ||
            token === '--data-binary' ||
            token === '--data-ascii' ||
            token.startsWith('--data=') ||
            token.startsWith('--data-raw=') ||
            token.startsWith('--data-binary=') ||
            token.startsWith('--data-ascii=')
        ) {
            const [val, nextIdx] = readValue(i, token);
            i = nextIdx;
            if (val !== undefined) {
                rawDataParts.push(val);
            }
        } else if (token === '--data-urlencode' || token.startsWith('--data-urlencode=')) {
            const [val, nextIdx] = readValue(i, token);
            i = nextIdx;
            if (val !== undefined) {
                const eqIdx = val.indexOf('=');
                if (eqIdx !== -1) {
                    urlEncodedRows.push({
                        id: `curl-ue-${urlEncodedRows.length}`,
                        key: val.slice(0, eqIdx),
                        value: val.slice(eqIdx + 1),
                        active: true,
                    });
                }
            }
        } else if (token === '-F' || token === '--form' || token.startsWith('--form=')) {
            const [val, nextIdx] = readValue(i, token);
            i = nextIdx;
            if (val !== undefined) {
                const eqIdx = val.indexOf('=');
                if (eqIdx !== -1) {
                    const key = val.slice(0, eqIdx);
                    const fieldVal = val.slice(eqIdx + 1);
                    const isFile = fieldVal.startsWith('@');
                    formDataRows.push({
                        id: `curl-fd-${formDataRows.length}`,
                        key,
                        type: isFile ? 'file' : 'text',
                        value: isFile ? fieldVal.slice(1) : fieldVal,
                        active: true,
                    });
                }
            }
        } else if (token === '-A' || token === '--user-agent' || token.startsWith('--user-agent=')) {
            const [val, nextIdx] = readValue(i, token);
            i = nextIdx;
            if (val) {
                headers['User-Agent'] = val;
            }
        } else if (token === '-b' || token === '--cookie' || token.startsWith('--cookie=')) {
            const [val, nextIdx] = readValue(i, token);
            i = nextIdx;
            if (val) {
                headers['Cookie'] = val;
            }
        } else if (
            token === '-o' ||
            token === '--output' ||
            token === '--connect-timeout' ||
            token === '--max-time' ||
            token === '-m' ||
            token === '--proxy' ||
            token === '-x'
        ) {
            // Skip value for known flags we do not map into the request model
            i++;
        } else if (!token.startsWith('-') && !url) {
            url = token;
        }
    }

    if (!url) {
        return null;
    }

    let body: RequestBody = { mode: 'none' };
    if (formDataRows.length > 0) {
        body = { mode: 'form-data', rows: formDataRows };
    } else if (urlEncodedRows.length > 0) {
        body = { mode: 'x-www-form-urlencoded', rows: urlEncodedRows };
    } else if (rawDataParts.length > 0) {
        const value = rawDataParts.join('&');
        const contentTypeKey = Object.keys(headers).find(k => k.toLowerCase() === 'content-type');
        const contentType = contentTypeKey ? headers[contentTypeKey] : '';
        body = {
            mode: 'raw',
            rawType: detectRawType(contentType, value),
            value,
        };
    }

    const hasBody = body.mode !== 'none';
    let method = explicitMethod || (hasBody && !forceGet ? 'POST' : 'GET');
    if (forceGet) {
        method = 'GET';
    }

    return { method, url, headers, body, auth };
}
