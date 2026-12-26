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
