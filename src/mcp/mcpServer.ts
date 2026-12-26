import * as readline from 'readline';
import {
  CliConfigError,
  exportRequestAsCurl,
  listWorkspace,
  runCollectionCli,
} from '../cli/cliRunner';

const MCP_PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = {
  name: 'liteclient-mcp',
  version: '0.20.0',
};

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
  };
}

export const MCP_TOOLS = [
  {
    name: 'liteclient_list',
    description:
      'List LiteClient collections, requests, and environment variable names (never returns secret values).',
    inputSchema: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: 'Storage directory (default: .liteclient).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'liteclient_run_collection',
    description:
      'Run a LiteClient collection or folder with secret redaction and guardrails. Defaults to readOnly: true.',
    inputSchema: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: 'Storage directory (default: .liteclient).' },
        collection: { type: 'string', description: 'Collection name or ID.' },
        folder: { type: 'string', description: 'Optional folder name or ID to scope the run.' },
        env: { type: 'string', description: 'Optional environment name or ID.' },
        envAllowlist: {
          type: 'array',
          items: { type: 'string' },
          description: 'Allowed environment names or IDs.',
        },
        readOnly: {
          type: 'boolean',
          description: 'Only allow GET, HEAD, and OPTIONS requests (default: true).',
        },
        delayMs: { type: 'number', description: 'Delay between requests in milliseconds.' },
        timeoutMs: { type: 'number', description: 'Per-request and script timeout in milliseconds.' },
        includeBody: {
          type: 'boolean',
          description: 'Include truncated, redacted response bodies (default: false).',
        },
      },
      required: ['collection'],
      additionalProperties: false,
    },
  },
  {
    name: 'liteclient_run_request',
    description:
      'Run a single saved LiteClient request with secret redaction and guardrails. Defaults to readOnly: true.',
    inputSchema: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: 'Storage directory (default: .liteclient).' },
        collection: { type: 'string', description: 'Collection name or ID.' },
        request: { type: 'string', description: 'Request name or ID.' },
        env: { type: 'string', description: 'Optional environment name or ID.' },
        envAllowlist: {
          type: 'array',
          items: { type: 'string' },
          description: 'Allowed environment names or IDs.',
        },
        readOnly: {
          type: 'boolean',
          description: 'Only allow GET, HEAD, and OPTIONS requests (default: true).',
        },
        timeoutMs: { type: 'number', description: 'Per-request and script timeout in milliseconds.' },
        includeBody: {
          type: 'boolean',
          description: 'Include truncated, redacted response body (default: false).',
        },
      },
      required: ['collection', 'request'],
      additionalProperties: false,
    },
  },
  {
    name: 'liteclient_export_curl',
    description:
      'Export a saved LiteClient request as a shell-ready curl command with {{variables}} kept unexpanded.',
    inputSchema: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: 'Storage directory (default: .liteclient).' },
        collection: { type: 'string', description: 'Collection name or ID.' },
        request: { type: 'string', description: 'Request name or ID.' },
      },
      required: ['collection', 'request'],
      additionalProperties: false,
    },
  },
] as const;

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const filtered = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  return filtered.length > 0 ? filtered : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function textResult(text: string, isError = false): {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
} {
  return isError
    ? { content: [{ type: 'text', text }], isError: true }
    : { content: [{ type: 'text', text }] };
}

async function callTool(name: string, args: Record<string, unknown>) {
  const dir = asString(args.dir) || '.liteclient';

  if (name === 'liteclient_list') {
    const report = await listWorkspace(dir);
    return textResult(JSON.stringify(report, null, 2));
  }

  if (name === 'liteclient_export_curl') {
    const collection = asString(args.collection);
    const request = asString(args.request);
    if (!collection || !request) {
      throw new CliConfigError('Both "collection" and "request" are required.');
    }
    const curl = await exportRequestAsCurl(dir, collection, request);
    return textResult(curl);
  }

  if (name === 'liteclient_run_collection') {
    const collection = asString(args.collection);
    if (!collection) {
      throw new CliConfigError('"collection" is required.');
    }
    const report = await runCollectionCli({
      dir,
      collectionNameOrId: collection,
      folderNameOrId: asString(args.folder),
      envNameOrId: asString(args.env),
      envAllowlist: asStringArray(args.envAllowlist),
      readOnly: args.readOnly === undefined ? true : Boolean(args.readOnly),
      delayMs: asNumber(args.delayMs),
      timeoutMs: asNumber(args.timeoutMs),
      includeBody: Boolean(args.includeBody),
    });
    return textResult(JSON.stringify(report, null, 2), report.summary.failed > 0);
  }

  if (name === 'liteclient_run_request') {
    const collection = asString(args.collection);
    const request = asString(args.request);
    if (!collection || !request) {
      throw new CliConfigError('Both "collection" and "request" are required.');
    }
    const report = await runCollectionCli({
      dir,
      collectionNameOrId: collection,
      requestNameOrId: request,
      envNameOrId: asString(args.env),
      envAllowlist: asStringArray(args.envAllowlist),
      readOnly: args.readOnly === undefined ? true : Boolean(args.readOnly),
      timeoutMs: asNumber(args.timeoutMs),
      includeBody: Boolean(args.includeBody),
    });
    return textResult(JSON.stringify(report, null, 2), report.summary.failed > 0);
  }

  return undefined;
}

export async function handleMcpMessage(msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const id = msg.id ?? null;

  // Notifications carry no id and expect no response.
  if (msg.id === undefined && msg.method.startsWith('notifications/')) {
    return null;
  }

  if (msg.method === 'initialize') {
    const requestedVersion =
      msg.params && typeof msg.params.protocolVersion === 'string'
        ? msg.params.protocolVersion
        : MCP_PROTOCOL_VERSION;
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: requestedVersion,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    };
  }

  if (msg.method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (msg.method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: MCP_TOOLS },
    };
  }

  if (msg.method === 'tools/call') {
    const params = msg.params || {};
    const name = asString(params.name);
    if (!name) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: 'Missing tool "name".' },
      };
    }

    const args =
      params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {};

    try {
      const result = await callTool(name, args);
      if (!result) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Unknown tool: ${name}` },
        };
      }
      return { jsonrpc: '2.0', id, result };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        jsonrpc: '2.0',
        id,
        result: textResult(message, true),
      };
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${msg.method}` },
  };
}

export function startMcpStdioServer(): void {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return;
    }

    let parsed: JsonRpcRequest;
    try {
      parsed = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      const errResp: JsonRpcResponse = {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      };
      process.stdout.write(`${JSON.stringify(errResp)}\n`);
      return;
    }

    void handleMcpMessage(parsed).then((resp) => {
      if (resp) {
        process.stdout.write(`${JSON.stringify(resp)}\n`);
      }
    });
  });
}
