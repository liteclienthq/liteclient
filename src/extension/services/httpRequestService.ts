import * as http from 'http';
import * as https from 'https';
import * as zlib from 'zlib';
import { substituteVariablesInRequest } from '../utils/variableSubstitution';
import { AuthConfig, RequestBody, FormDataRow } from '../../shared/models';
import FormData from 'form-data';

export interface RequestPayload {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: RequestBody;
  auth?: AuthConfig;
}

export interface ResponseData {
  body: string;
  status: string;
  headers: Record<string, string>;
  time?: number;
  isError?: boolean;
  errorType?: 'network' | 'timeout' | 'invalid_url' | 'unknown' | 'unresolved_variables' | 'cancelled';
  setCookieHeaders?: string[];
}

export interface RequestOptions {
  signal?: AbortSignal;
  timeout?: number;
  cookieString?: string;
  resolvedOAuth2Token?: string;
  /** Route through VS Code's patched http/https transport when an explicit proxy is configured */
  useProxyPatch?: boolean;
}

interface RawHttpResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  setCookieHeaders: string[];
  body: string;
}

class ResponseSizeLimitError extends Error {
  constructor(maxBytes: number) {
    super(`Response body exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))}MB)`);
    this.name = 'ResponseSizeLimitError';
  }
}

export class HttpRequestService {
  private static readonly DEFAULT_TIMEOUT = 30000;
  private static readonly MAX_REDIRECTS = 20;
  private static readonly MAX_RESPONSE_BYTES = 25 * 1024 * 1024;

  private static hasHeader(headers: Record<string, string>, name: string): boolean {
    const target = name.toLowerCase();
    return Object.keys(headers).some(key => key.toLowerCase() === target);
  }

  private static deleteHeader(headers: Record<string, string>, name: string): void {
    const target = name.toLowerCase();
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === target) {
        delete headers[key];
      }
    }
  }

  private static getHeaderValue(headers: Record<string, string>, name: string): string {
    const target = name.toLowerCase();
    const key = Object.keys(headers).find(k => k.toLowerCase() === target);
    return key ? headers[key] : '';
  }

  private static createAbortError(): Error {
    const err = new Error('The operation was aborted');
    err.name = 'AbortError';
    return err;
  }

  private static decompressStream(
    res: http.IncomingMessage,
    contentEncoding: string | undefined
  ): NodeJS.ReadableStream {
    const encoding = (contentEncoding || '').trim().toLowerCase();
    if (encoding === 'gzip' || encoding === 'x-gzip') {
      return res.pipe(zlib.createGunzip());
    }
    if (encoding === 'deflate') {
      return res.pipe(zlib.createInflate());
    }
    if (encoding === 'br') {
      return res.pipe(zlib.createBrotliDecompress());
    }
    return res;
  }

  private static hasProxyEnv(): boolean {
    return Boolean(
      process.env.HTTP_PROXY ||
      process.env.http_proxy ||
      process.env.HTTPS_PROXY ||
      process.env.https_proxy ||
      process.env.ALL_PROXY ||
      process.env.all_proxy
    );
  }

  private static resolveRequestFn(
    transport: typeof http | typeof https,
    useProxyPatch: boolean
  ): typeof http.request {
    if (!useProxyPatch && !HttpRequestService.hasProxyEnv()) {
      const original = (transport as { __vscodeOriginal?: { request?: typeof http.request } }).__vscodeOriginal?.request;
      if (typeof original === 'function') {
        return original;
      }
    }
    return transport.request.bind(transport);
  }

  private static executeHttpRequest(
    targetUrl: URL,
    method: string,
    headers: Record<string, string>,
    body: Buffer | string | undefined,
    signal: AbortSignal,
    maxBytes: number,
    useProxyPatch: boolean
  ): Promise<RawHttpResponse> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(HttpRequestService.createAbortError());
        return;
      }

      let settled = false;
      const finishResolve = (value: RawHttpResponse) => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve(value);
        }
      };
      const finishReject = (err: Error) => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err);
        }
      };

      const transport = targetUrl.protocol === 'https:' ? https : http;
      const requestHeaders: Record<string, string> = { ...headers };

      if (body !== undefined && !HttpRequestService.hasHeader(requestHeaders, 'content-length')) {
        const length = typeof body === 'string' ? Buffer.byteLength(body) : body.byteLength;
        requestHeaders['Content-Length'] = String(length);
      }

      const requestFn = HttpRequestService.resolveRequestFn(transport, useProxyPatch);
      const req = requestFn(
        targetUrl,
        {
          method,
          headers: requestHeaders,
        },
        (res) => {
          const status = res.statusCode || 0;
          const statusText = res.statusMessage || '';
          const setCookieRaw = res.headers['set-cookie'];
          const setCookieHeaders = Array.isArray(setCookieRaw)
            ? setCookieRaw
            : setCookieRaw
              ? [setCookieRaw]
              : [];

          const responseHeaders: Record<string, string> = {};
          for (const [key, value] of Object.entries(res.headers)) {
            if (value === undefined) {
              continue;
            }
            responseHeaders[key] = Array.isArray(value) ? value.join(', ') : value;
          }

          if (status >= 300 && status < 400 && responseHeaders['location']) {
            res.resume();
            finishResolve({ status, statusText, headers: responseHeaders, setCookieHeaders, body: '' });
            return;
          }

          const contentLengthHeader = responseHeaders['content-length'];
          if (contentLengthHeader) {
            const contentLength = Number.parseInt(contentLengthHeader, 10);
            if (Number.isFinite(contentLength) && contentLength > maxBytes) {
              res.destroy();
              finishReject(new ResponseSizeLimitError(maxBytes));
              return;
            }
          }

          const encoding = responseHeaders['content-encoding'];
          let stream: NodeJS.ReadableStream;
          try {
            stream = HttpRequestService.decompressStream(res, encoding);
          } catch (err) {
            res.destroy();
            finishReject(err instanceof Error ? err : new Error(String(err)));
            return;
          }

          const chunks: Buffer[] = [];
          let totalBytes = 0;

          stream.on('data', (chunk: Buffer | string) => {
            if (signal.aborted) {
              res.destroy();
              finishReject(HttpRequestService.createAbortError());
              return;
            }
            const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
            totalBytes += buf.byteLength;
            if (totalBytes > maxBytes) {
              res.destroy();
              if (stream !== res && 'destroy' in stream && typeof stream.destroy === 'function') {
                stream.destroy();
              }
              finishReject(new ResponseSizeLimitError(maxBytes));
              return;
            }
            chunks.push(buf);
          });

          stream.on('end', () => {
            finishResolve({
              status,
              statusText,
              headers: responseHeaders,
              setCookieHeaders,
              body: Buffer.concat(chunks).toString('utf8'),
            });
          });

          stream.on('error', (err) => {
            if (signal.aborted) {
              finishReject(HttpRequestService.createAbortError());
              return;
            }
            finishReject(err instanceof Error ? err : new Error(String(err)));
          });

          res.on('error', (err) => {
            if (signal.aborted) {
              finishReject(HttpRequestService.createAbortError());
              return;
            }
            finishReject(err instanceof Error ? err : new Error(String(err)));
          });
        }
      );

      const onAbort = () => {
        const abortErr = HttpRequestService.createAbortError();
        req.destroy(abortErr);
        finishReject(abortErr);
      };

      const cleanup = () => {
        signal.removeEventListener('abort', onAbort);
      };

      signal.addEventListener('abort', onAbort, { once: true });

      req.on('error', (err) => {
        if (signal.aborted) {
          finishReject(HttpRequestService.createAbortError());
          return;
        }
        finishReject(err instanceof Error ? err : new Error(String(err)));
      });

      if (body !== undefined) {
        req.write(body);
      }
      req.end();
    });
  }

  static async sendRequest(
    payload: RequestPayload,
    environmentVariables: Record<string, string> = {},
    options: RequestOptions = {}
  ): Promise<ResponseData> {
    const { signal, timeout = HttpRequestService.DEFAULT_TIMEOUT, cookieString, useProxyPatch = false } = options;

    const combinedController = new AbortController();
    const timeoutId = setTimeout(() => combinedController.abort(), timeout);
    const onExternalAbort = () => combinedController.abort();

    if (signal) {
      if (signal.aborted) {
        combinedController.abort();
      } else {
        signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const combinedSignal = combinedController.signal;

    try {
      // Perform variable substitution on the request payload
      const substitutedPayload = substituteVariablesInRequest(payload, environmentVariables);

      // Validate URL before making request
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(substitutedPayload.url);
      } catch {
        const hasUnresolvedVars = substitutedPayload.url.includes('{{') && substitutedPayload.url.includes('}}');

        if (hasUnresolvedVars) {
          return {
            body: `Invalid URL: "${substitutedPayload.url}"

This URL contains unresolved environment variables (e.g., {{port}}).
This usually means the environment is not selected or the variable is not defined.

Please check:
1. You have selected an environment in the request panel or sidebar
2. The environment contains all required variables
3. The variable names are spelled correctly`,
            status: 'Invalid URL',
            headers: {},
            isError: true,
            errorType: 'unresolved_variables' as const
          };
        } else {
          return {
            body: `Invalid URL: "${substitutedPayload.url}"\n\nPlease enter a valid URL starting with http:// or https://`,
            status: 'Invalid URL',
            headers: {},
            isError: true,
            errorType: 'invalid_url' as const
          };
        }
      }

      // Check for supported protocols
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        return {
          body: `Unsupported protocol: "${parsedUrl.protocol}"\n\nOnly http:// and https:// protocols are supported.`,
          status: 'Invalid Protocol',
          headers: {},
          isError: true,
          errorType: 'invalid_url'
        };
      }

      const headers: Record<string, string> = { ...(substitutedPayload.headers || {}) };

      // Apply authentication
      // Note: OAuth2 tokens should be resolved before calling sendRequest
      const auth = substitutedPayload.auth;
      if (auth && auth.type !== 'none') {
        if (auth.type === 'bearer' && auth.bearer?.token) {
          headers['Authorization'] = `Bearer ${auth.bearer.token}`;
        } else if (auth.type === 'basic' && auth.basic) {
          const credentials = Buffer.from(`${auth.basic.username}:${auth.basic.password}`).toString('base64');
          headers['Authorization'] = `Basic ${credentials}`;
        } else if (auth.type === 'apikey' && auth.apikey?.key && auth.apikey?.value) {
          if (auth.apikey.addTo === 'header') {
            headers[auth.apikey.key] = auth.apikey.value;
          } else if (auth.apikey.addTo === 'query') {
            parsedUrl.searchParams.set(auth.apikey.key, auth.apikey.value);
          }
        } else if (auth.type === 'oauth2' && options.resolvedOAuth2Token) {
          headers['Authorization'] = `Bearer ${options.resolvedOAuth2Token}`;
        }
      }

      // Inject cookies from cookie jar if not already set by user
      if (cookieString && !HttpRequestService.hasHeader(headers, 'cookie')) {
        headers['Cookie'] = cookieString;
      }

      let requestBody: Buffer | string | undefined;

      // Only add body if it exists and method allows it
      if (substitutedPayload.body && substitutedPayload.body.mode !== 'none' && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(substitutedPayload.method)) {
        const body = substitutedPayload.body;

        if (body.mode === 'raw') {
          if (!HttpRequestService.hasHeader(headers, 'content-type')) {
            if (body.rawType === 'json') {
              headers['Content-Type'] = 'application/json';
            } else if (body.rawType === 'html') {
              headers['Content-Type'] = 'text/html';
            } else if (body.rawType === 'xml') {
              headers['Content-Type'] = 'application/xml';
            } else if (body.rawType === 'text' || body.rawType === 'javascript') {
              headers['Content-Type'] = 'text/plain';
            }
          }
          requestBody = body.value;
        } else if (body.mode === 'form-data') {
          const formData = new FormData();
          const sanitize = (s: string) => s.replace(/[\r\n"]/g, '_');

          body.rows.forEach((row: FormDataRow) => {
            if (row.active && row.key) {
              const rowType = row.type || 'text';
              const fieldName = sanitize(row.key);

              if (rowType === 'file') {
                if (row.file) {
                  const buffer = Buffer.from(row.file.data, 'base64');
                  formData.append(fieldName, buffer, {
                    filename: sanitize(row.file.name),
                    contentType: row.file.type || 'application/octet-stream'
                  });
                }
              } else {
                formData.append(fieldName, row.value || '');
              }
            }
          });

          const formHeaders = formData.getHeaders();
          for (const [key, value] of Object.entries(formHeaders)) {
            headers[key] = value;
          }
          requestBody = formData.getBuffer();
        } else if (body.mode === 'x-www-form-urlencoded') {
          const params = new URLSearchParams();
          body.rows.forEach((row: any) => {
            if (row.active && row.key) {
              params.append(row.key, row.value || '');
            }
          });
          if (!HttpRequestService.hasHeader(headers, 'content-type')) {
            headers['Content-Type'] = 'application/x-www-form-urlencoded';
          }
          requestBody = params.toString();
        }
      }

      const startTime = Date.now();

      // Manual redirect handling to capture Set-Cookie headers and strip cross-origin credentials
      let currentUrl = parsedUrl;
      let currentMethod = substitutedPayload.method.toUpperCase();
      let currentHeaders: Record<string, string> = { ...headers };
      let currentBody: Buffer | string | undefined = requestBody;
      let finalResponse: RawHttpResponse;
      const allSetCookieHeaders: string[] = [];
      let redirectCount = 0;

      while (true) {
        const res = await HttpRequestService.executeHttpRequest(
          currentUrl,
          currentMethod,
          currentHeaders,
          currentBody,
          combinedSignal,
          HttpRequestService.MAX_RESPONSE_BYTES,
          useProxyPatch
        );

        if (res.setCookieHeaders.length > 0) {
          allSetCookieHeaders.push(...res.setCookieHeaders);
        }

        if (res.status >= 300 && res.status < 400) {
          const location = res.headers['location'];
          if (!location) {
            finalResponse = res;
            break;
          }

          redirectCount++;
          if (redirectCount > HttpRequestService.MAX_REDIRECTS) {
            return {
              body: `Too many redirects (>${HttpRequestService.MAX_REDIRECTS})`,
              status: 'Redirect Error',
              headers: {},
              isError: true,
              errorType: 'network' as const
            };
          }

          const previousUrl = currentUrl;
          const nextUrl = new URL(location, currentUrl);

          if (!['http:', 'https:'].includes(nextUrl.protocol)) {
            return {
              body: `Unsupported redirect protocol: "${nextUrl.protocol}"\n\nOnly http:// and https:// protocols are supported.`,
              status: 'Invalid Redirect',
              headers: {},
              isError: true,
              errorType: 'invalid_url'
            };
          }

          const isCrossOrigin = nextUrl.origin !== previousUrl.origin;
          const nextHeaders: Record<string, string> = { ...currentHeaders };

          if (isCrossOrigin) {
            // Never leak credentials or cookies across origins on redirect
            HttpRequestService.deleteHeader(nextHeaders, 'authorization');
            HttpRequestService.deleteHeader(nextHeaders, 'proxy-authorization');
            HttpRequestService.deleteHeader(nextHeaders, 'cookie');
          } else if (res.setCookieHeaders.length > 0) {
            const existingCookies = HttpRequestService.getHeaderValue(nextHeaders, 'cookie');
            const newCookies = res.setCookieHeaders.map(c => c.split(';')[0]).join('; ');
            HttpRequestService.deleteHeader(nextHeaders, 'cookie');
            nextHeaders['Cookie'] = existingCookies ? `${existingCookies}; ${newCookies}` : newCookies;
          }

          // For 303 (non-GET/HEAD) or 301/302 POST redirects, switch to GET and remove body headers
          if (
            (res.status === 303 && currentMethod !== 'GET' && currentMethod !== 'HEAD') ||
            ((res.status === 301 || res.status === 302) && currentMethod === 'POST')
          ) {
            HttpRequestService.deleteHeader(nextHeaders, 'content-type');
            HttpRequestService.deleteHeader(nextHeaders, 'content-length');
            currentMethod = 'GET';
            currentBody = undefined;
          }

          // Ensure Host header isn't carried across redirects
          HttpRequestService.deleteHeader(nextHeaders, 'host');

          currentUrl = nextUrl;
          currentHeaders = nextHeaders;
        } else {
          finalResponse = res;
          break;
        }
      }

      const duration = Date.now() - startTime;

      return {
        body: finalResponse.body,
        status: `${finalResponse.status} ${finalResponse.statusText}`.trim(),
        headers: finalResponse.headers,
        time: duration,
        isError: finalResponse.status >= 400,
        setCookieHeaders: allSetCookieHeaders
      };

    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        if (signal?.aborted) {
          return {
            body: 'Request Cancelled\n\nThe request was cancelled by the user.',
            status: 'Cancelled',
            headers: {},
            isError: true,
            errorType: 'cancelled'
          };
        }
        return {
          body: `Request Timeout\n\nThe server took too long to respond (timeout: ${timeout / 1000}s).`,
          status: 'Timeout',
          headers: {},
          isError: true,
          errorType: 'timeout'
        };
      }

      const errorMessage = error instanceof Error ? error.message : String(error);

      if (errorMessage.includes('fetch') ||
        errorMessage.includes('network') ||
        errorMessage.includes('ENOTFOUND') ||
        errorMessage.includes('ECONNREFUSED') ||
        errorMessage.includes('ECONNRESET') ||
        errorMessage.includes('Failed to fetch')) {
        return {
          body: `Network Error\n\nCould not connect to the server. Please check:\n• The URL is correct\n• The server is running\n• Your internet connection is active\n\nDetails: ${errorMessage}`,
          status: 'Network Error',
          headers: {},
          isError: true,
          errorType: 'network'
        };
      }

      if (errorMessage.includes('timeout') || errorMessage.includes('ETIMEDOUT')) {
        return {
          body: `Request Timeout\n\nThe server took too long to respond.\n\nDetails: ${errorMessage}`,
          status: 'Timeout',
          headers: {},
          isError: true,
          errorType: 'timeout'
        };
      }

      return {
        body: `Request Failed\n\nAn unexpected error occurred.\n\nDetails: ${errorMessage}`,
        status: 'Error',
        headers: {},
        isError: true,
        errorType: 'unknown'
      };
    } finally {
      clearTimeout(timeoutId);
      if (signal) {
        signal.removeEventListener('abort', onExternalAbort);
      }
    }
  }
}
