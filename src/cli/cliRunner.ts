import * as fs from 'fs/promises';
import * as path from 'path';
import type { Collection, CollectionItem, FolderItem, RequestItem } from '../extension/services/collectionService';
import { HttpRequestService } from '../extension/services/httpRequestService';
import { ScriptRunner } from '../extension/services/scriptRunner';
import { resolveVariables } from '../extension/utils/variableResolver';
import { generateCurl } from '../shared/curl';
import type { Environment, EnvironmentVariable, ScriptTestResult } from '../shared/models';

const SAFE_READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const SENSITIVE_HEADER_NAMES = new Set(['authorization', 'proxy-authorization', 'cookie', 'set-cookie', 'x-api-key']);
const DEFAULT_BODY_PREVIEW_LIMIT = 4096;

export type CliOutputFormat = 'text' | 'json' | 'junit';

export interface CliRunOptions {
  dir: string;
  collectionNameOrId: string;
  folderNameOrId?: string;
  requestNameOrId?: string;
  envNameOrId?: string;
  envAllowlist?: string[];
  readOnly?: boolean;
  delayMs?: number;
  timeoutMs?: number;
  includeBody?: boolean;
}

export interface CliRequestSummary {
  id: string;
  name: string;
  folder?: string;
  method: string;
  url: string;
  status: string;
  durationMs: number;
  passed: boolean;
  blockedByGuardrail?: boolean;
  error?: string;
  scriptError?: string;
  testResults: ScriptTestResult[];
  bodyPreview?: string;
}

export interface CliRunReport {
  collection: { id: string; name: string };
  environment?: string;
  readOnly: boolean;
  summary: {
    total: number;
    passed: number;
    failed: number;
    durationMs: number;
  };
  results: CliRequestSummary[];
}

export interface CliListCollection {
  id: string;
  name: string;
  requests: Array<{
    id: string;
    name: string;
    folder?: string;
    method: string;
    url: string;
  }>;
}

export interface CliListReport {
  dir: string;
  collections: CliListCollection[];
  environments: Array<{
    id: string;
    name: string;
    variables: Array<{ name: string; type: 'default' | 'secret'; enabled: boolean }>;
  }>;
}

export class CliConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliConfigError';
  }
}

function normalizeCollection(raw: any): Collection {
  const items: CollectionItem[] = Array.isArray(raw.items)
    ? raw.items
    : Array.isArray(raw.requests)
      ? raw.requests.map((r: any) => ({ ...r, type: 'request' as const }))
      : [];

  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? ''),
    description: raw.description,
    variables: Array.isArray(raw.variables) ? raw.variables : [],
    items,
  };
}

async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    return JSON.parse(content) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return fallback;
    }
    throw new CliConfigError(`Failed to parse ${filePath}: ${(err as Error).message}`);
  }
}

export async function loadWorkspaceData(dir: string): Promise<{
  collections: Collection[];
  environments: Environment[];
}> {
  const resolvedDir = path.resolve(dir);
  const rawCollections = await readJsonFile<any[]>(path.join(resolvedDir, 'collections.json'), []);
  const rawEnvironments = await readJsonFile<Environment[]>(path.join(resolvedDir, 'environments.json'), []);

  return {
    collections: rawCollections.map(normalizeCollection),
    environments: Array.isArray(rawEnvironments) ? rawEnvironments : [],
  };
}

function collectSecretValues(
  globals: Environment | undefined,
  selectedEnv: Environment | undefined,
  collectionVariables: EnvironmentVariable[]
): string[] {
  const secrets = new Set<string>();
  const addFrom = (vars?: EnvironmentVariable[]) => {
    if (!vars) { return; }
    for (const v of vars) {
      if (v.type === 'secret' && v.enabled) {
        const val = v.currentValue ?? v.initialValue;
        if (val && val.length >= 4) {
          secrets.add(val);
        }
      }
    }
  };

  addFrom(globals?.variables);
  addFrom(selectedEnv?.variables);
  addFrom(collectionVariables);
  // Longest first so partial secrets don't leave fragments behind
  return Array.from(secrets).sort((a, b) => b.length - a.length);
}

export function redactText(text: string, secretValues: string[]): string {
  let result = text;
  for (const secret of secretValues) {
    if (secret && result.includes(secret)) {
      result = result.split(secret).join('[REDACTED]');
    }
  }
  // Redact common bearer/basic header lines if echoed in bodies or errors
  result = result.replace(/(authorization\s*:\s*)(?:bearer|basic)\s+\S+/gi, '$1[REDACTED]');
  return result;
}

export function redactHeaders(headers: Record<string, string>, secretValues: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    out[k] = SENSITIVE_HEADER_NAMES.has(k.toLowerCase()) ? '[REDACTED]' : redactText(v, secretValues);
  }
  return out;
}

function flattenRequests(items: CollectionItem[], folderPrefix = ''): Array<{ request: RequestItem; folder?: string }> {
  const out: Array<{ request: RequestItem; folder?: string }> = [];
  for (const item of items) {
    if (item.type === 'request') {
      out.push({ request: item, folder: folderPrefix || undefined });
    } else if (item.type === 'folder') {
      const nextPrefix = folderPrefix ? `${folderPrefix}/${item.name}` : item.name;
      out.push(...flattenRequests(item.items, nextPrefix));
    }
  }
  return out;
}

function findFolder(items: CollectionItem[], query: string): FolderItem | undefined {
  const target = query.toLowerCase();
  for (const item of items) {
    if (item.type === 'folder') {
      if (item.id === query || item.name.toLowerCase() === target) {
        return item;
      }
      const nested = findFolder(item.items, query);
      if (nested) { return nested; }
    }
  }
  return undefined;
}

export async function listWorkspace(dir: string): Promise<CliListReport> {
  const { collections, environments } = await loadWorkspaceData(dir);
  return {
    dir: path.resolve(dir),
    collections: collections.map(c => ({
      id: c.id,
      name: c.name,
      requests: flattenRequests(c.items).map(({ request, folder }) => ({
        id: request.id,
        name: request.name,
        folder,
        method: (request.method || 'GET').toUpperCase(),
        url: request.url,
      })),
    })),
    environments: environments.map(e => ({
      id: e.id,
      name: e.name,
      variables: (e.variables || []).map(v => ({
        name: v.name,
        type: v.type,
        enabled: v.enabled,
      })),
    })),
  };
}

export async function exportRequestAsCurl(
  dir: string,
  collectionNameOrId: string,
  requestNameOrId: string
): Promise<string> {
  const { collections } = await loadWorkspaceData(dir);
  const collection = collections.find(
    c => c.id === collectionNameOrId || c.name.toLowerCase() === collectionNameOrId.toLowerCase()
  );
  if (!collection) {
    throw new CliConfigError(`Collection not found: ${collectionNameOrId}`);
  }

  const all = flattenRequests(collection.items);
  const match = all.find(
    ({ request }) => request.id === requestNameOrId || request.name.toLowerCase() === requestNameOrId.toLowerCase()
  );
  if (!match) {
    throw new CliConfigError(`Request not found in "${collection.name}": ${requestNameOrId}`);
  }

  return generateCurl({
    method: match.request.method,
    url: match.request.url,
    headers: match.request.headers,
    body: match.request.body,
    auth: match.request.auth,
  });
}

function applyVarUpdates(
  updates: {
    environment: Record<string, string | null>;
    collection: Record<string, string | null>;
    globals: Record<string, string | null>;
  },
  state: {
    globals: Record<string, string>;
    collection: Record<string, string>;
    environment: Record<string, string>;
  }
): void {
  const apply = (target: Record<string, string>, patch: Record<string, string | null>) => {
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) {
        delete target[k];
      } else {
        target[k] = v;
      }
    }
  };
  apply(state.globals, updates.globals);
  apply(state.collection, updates.collection);
  apply(state.environment, updates.environment);
}

export async function runCollectionCli(options: CliRunOptions): Promise<CliRunReport> {
  const { collections, environments } = await loadWorkspaceData(options.dir);

  const collection = collections.find(
    c => c.id === options.collectionNameOrId || c.name.toLowerCase() === options.collectionNameOrId.toLowerCase()
  );
  if (!collection) {
    throw new CliConfigError(`Collection not found: ${options.collectionNameOrId}`);
  }

  const globals = environments.find(e => e.id === 'globals');
  let selectedEnv: Environment | undefined;
  if (options.envNameOrId) {
    selectedEnv = environments.find(
      e => e.id === options.envNameOrId || e.name.toLowerCase() === options.envNameOrId!.toLowerCase()
    );
    if (!selectedEnv) {
      throw new CliConfigError(`Environment not found: ${options.envNameOrId}`);
    }
  }

  if (options.envAllowlist && options.envAllowlist.length > 0) {
    const allowed = new Set(options.envAllowlist.map(s => s.toLowerCase()));
    const envLabel = selectedEnv?.name?.toLowerCase();
    const envId = selectedEnv?.id?.toLowerCase();
    if (!selectedEnv || (!allowed.has(envLabel || '') && !allowed.has(envId || ''))) {
      const requested = options.envNameOrId || '(none)';
      throw new CliConfigError(
        `Environment "${requested}" is blocked by --env-allowlist (${options.envAllowlist.join(', ')}).`
      );
    }
  }

  let items = collection.items;
  if (options.folderNameOrId) {
    const folder = findFolder(collection.items, options.folderNameOrId);
    if (!folder) {
      throw new CliConfigError(`Folder not found in "${collection.name}": ${options.folderNameOrId}`);
    }
    items = folder.items;
  }

  let requests = flattenRequests(items);
  if (options.requestNameOrId) {
    const target = options.requestNameOrId.toLowerCase();
    requests = requests.filter(({ request }) => request.id === options.requestNameOrId || request.name.toLowerCase() === target);
    if (requests.length === 0) {
      throw new CliConfigError(`Request not found in "${collection.name}": ${options.requestNameOrId}`);
    }
  }

  const collectionVariables = collection.variables || [];
  const secretValues = collectSecretValues(globals, selectedEnv, collectionVariables);

  const varState = {
    globals: {} as Record<string, string>,
    collection: {} as Record<string, string>,
    environment: {} as Record<string, string>,
  };

  for (const v of globals?.variables || []) {
    if (v.enabled) { varState.globals[v.name] = v.currentValue ?? v.initialValue; }
  }
  for (const v of collectionVariables) {
    if (v.enabled) { varState.collection[v.name] = v.currentValue ?? v.initialValue; }
  }
  for (const v of selectedEnv?.variables || []) {
    if (v.enabled) { varState.environment[v.name] = v.currentValue ?? v.initialValue; }
  }

  const scriptRunner = new ScriptRunner();
  const results: CliRequestSummary[] = [];
  const runStart = Date.now();

  for (let i = 0; i < requests.length; i++) {
    const { request, folder } = requests[i];
    const method = (request.method || 'GET').toUpperCase();

    if (options.readOnly && !SAFE_READ_ONLY_METHODS.has(method)) {
      results.push({
        id: request.id,
        name: request.name,
        folder,
        method,
        url: redactText(request.url, secretValues),
        status: 'Blocked',
        durationMs: 0,
        passed: false,
        blockedByGuardrail: true,
        error: `Blocked by --read-only (${method} is not allowed).`,
        testResults: [],
      });
      continue;
    }

    const mergedVars = resolveVariables({
      globals,
      collectionVariables,
      environment: selectedEnv,
    });
    Object.assign(mergedVars, varState.globals, varState.collection, varState.environment);

    const testResults: ScriptTestResult[] = [];
    let scriptError: string | undefined;

    if (request.preRequestScript) {
      const pre = await scriptRunner.runPreRequestScript(request.preRequestScript, {
        request: { method, url: request.url, headers: request.headers || {}, body: request.body },
        environmentVariables: varState.environment,
        collectionVariables: varState.collection,
        globalVariables: varState.globals,
        timeoutMs: options.timeoutMs,
      });
      testResults.push(...pre.testResults.map(t => ({
        ...t,
        error: t.error ? redactText(t.error, secretValues) : undefined,
      })));
      if (pre.error) {
        scriptError = redactText(pre.error, secretValues);
      }
      if (pre.variableUpdates) {
        applyVarUpdates(pre.variableUpdates, varState);
        Object.assign(mergedVars, varState.globals, varState.collection, varState.environment);
      }
    }

    const response = await HttpRequestService.sendRequest(
      {
        method,
        url: request.url,
        headers: request.headers || {},
        body: request.body || { mode: 'none' },
        auth: request.auth,
      },
      mergedVars,
      { timeout: options.timeoutMs }
    );

    if (request.postResponseScript) {
      const post = await scriptRunner.runPostResponseScript(request.postResponseScript, {
        request: { method, url: request.url, headers: request.headers || {}, body: request.body },
        response: {
          code: parseInt(response.status, 10) || 0,
          status: response.status,
          headers: response.headers,
          body: response.body,
        },
        environmentVariables: varState.environment,
        collectionVariables: varState.collection,
        globalVariables: varState.globals,
        timeoutMs: options.timeoutMs,
      });
      testResults.push(...post.testResults.map(t => ({
        ...t,
        error: t.error ? redactText(t.error, secretValues) : undefined,
      })));
      if (post.error) {
        const redactedErr = redactText(post.error, secretValues);
        scriptError = scriptError ? `${scriptError}; ${redactedErr}` : redactedErr;
      }
      if (post.variableUpdates) {
        applyVarUpdates(post.variableUpdates, varState);
      }
    }

    const hasFailedTests = testResults.some(t => !t.passed);
    const passed = !response.isError && !hasFailedTests && !scriptError;

    // Collect any newly created secret values from scripts before redacting outputs
    const dynamicSecrets = [...secretValues];
    const bodyPreview = options.includeBody
      ? redactText(response.body.slice(0, DEFAULT_BODY_PREVIEW_LIMIT), dynamicSecrets)
      : undefined;

    results.push({
      id: request.id,
      name: request.name,
      folder,
      method,
      url: redactText(request.url, dynamicSecrets),
      status: response.status,
      durationMs: response.time ?? 0,
      passed,
      error: response.isError ? redactText(response.body, dynamicSecrets) : undefined,
      scriptError,
      testResults,
      ...(bodyPreview !== undefined ? { bodyPreview } : {}),
    });

    if (options.delayMs && options.delayMs > 0 && i < requests.length - 1) {
      await new Promise(resolve => setTimeout(resolve, options.delayMs));
    }
  }

  return {
    collection: { id: collection.id, name: collection.name },
    environment: selectedEnv?.name,
    readOnly: Boolean(options.readOnly),
    summary: {
      total: results.length,
      passed: results.filter(r => r.passed).length,
      failed: results.filter(r => !r.passed).length,
      durationMs: Date.now() - runStart,
    },
    results,
  };
}

export function formatRunText(report: CliRunReport): string {
  const lines: string[] = [];
  const envLabel = report.environment ? ` (env: ${report.environment})` : '';
  const modeLabel = report.readOnly ? ' [read-only]' : '';
  lines.push(`LiteClient Run: ${report.collection.name}${envLabel}${modeLabel}`);
  lines.push('');

  for (const r of report.results) {
    const icon = r.passed ? 'PASS' : 'FAIL';
    const label = r.folder ? `${r.folder}/${r.name}` : r.name;
    lines.push(`[${icon}] ${r.method} ${label} — ${r.status} (${r.durationMs}ms)`);
    if (r.error) {
      lines.push(`       error: ${r.error}`);
    }
    if (r.scriptError) {
      lines.push(`       script: ${r.scriptError}`);
    }
    for (const t of r.testResults) {
      lines.push(`       ${t.passed ? '✓' : '✗'} ${t.name}${t.error ? `: ${t.error}` : ''}`);
    }
  }

  lines.push('');
  lines.push(
    `Summary: ${report.summary.passed}/${report.summary.total} passed, ${report.summary.failed} failed (${report.summary.durationMs}ms)`
  );
  return lines.join('\n');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatRunJunit(report: CliRunReport): string {
  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(
    `<testsuite name="${escapeXml(report.collection.name)}" tests="${report.summary.total}" failures="${report.summary.failed}" time="${(report.summary.durationMs / 1000).toFixed(3)}">`
  );
  for (const r of report.results) {
    const className = escapeXml(r.folder ? `${report.collection.name}/${r.folder}` : report.collection.name);
    const name = escapeXml(`${r.method} ${r.name}`);
    const time = (r.durationMs / 1000).toFixed(3);
    if (r.passed) {
      lines.push(`  <testcase classname="${className}" name="${name}" time="${time}" />`);
    } else {
      const msg = r.error || r.scriptError || r.testResults.filter(t => !t.passed).map(t => `${t.name}: ${t.error || 'failed'}`).join('; ') || 'Request failed';
      lines.push(`  <testcase classname="${className}" name="${name}" time="${time}">`);
      lines.push(`    <failure message="${escapeXml(msg)}">${escapeXml(msg)}</failure>`);
      lines.push('  </testcase>');
    }
  }
  lines.push('</testsuite>');
  return lines.join('\n');
}

export function formatListText(report: CliListReport): string {
  const lines: string[] = [];
  lines.push(`Workspace: ${report.dir}`);
  lines.push('');

  lines.push(`Collections (${report.collections.length}):`);
  for (const c of report.collections) {
    lines.push(`  - ${c.name} (${c.requests.length} requests)`);
    for (const r of c.requests) {
      const label = r.folder ? `${r.folder}/${r.name}` : r.name;
      lines.push(`      ${r.method.padEnd(7)} ${label}  ${r.url}`);
    }
  }

  lines.push('');
  lines.push(`Environments (${report.environments.length}):`);
  for (const e of report.environments) {
    const vars = e.variables.map(v => (v.type === 'secret' ? `${v.name} (secret)` : v.name)).join(', ');
    lines.push(`  - ${e.name}${vars ? `: ${vars}` : ''}`);
  }
  return lines.join('\n');
}
