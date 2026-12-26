import {
  CliConfigError,
  type CliOutputFormat,
  exportRequestAsCurl,
  formatListText,
  formatRunJunit,
  formatRunText,
  listWorkspace,
  runCollectionCli,
} from './cliRunner';

interface ParsedArgs {
  command?: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(arg);
    }
  }

  return {
    command: positionals[0],
    positionals: positionals.slice(1),
    flags,
  };
}

function getStringFlag(flags: Record<string, string | boolean>, name: string): string | undefined {
  const val = flags[name];
  return typeof val === 'string' ? val : undefined;
}

function printHelp(): void {
  console.log(`LiteClient CLI — local-first API runner for developers, CI, and AI agents

Usage:
  liteclient list [--dir .liteclient] [--format text|json]
  liteclient run <collection> [options]
  liteclient curl <collection> <request> [--dir .liteclient]

Options for "run":
  --dir <path>              Storage directory (default: .liteclient)
  --env <name|id>           Environment to use
  --folder <name|id>        Run only requests inside a folder
  --request <name|id>       Run a single request
  --env-allowlist <a,b>     Only allow running against listed environments
  --read-only               Allow only GET, HEAD, and OPTIONS requests
  --delay-ms <ms>           Delay between requests in ms
  --timeout-ms <ms>         Per-request/script timeout in ms
  --include-body            Include truncated response body (redacted)
  --format <text|json|junit> Output format (default: text)

Exit codes:
  0  All executed requests and tests passed
  1  One or more requests, tests, or guardrails failed
  2  Invalid usage or configuration error`);
}

async function main(): Promise<void> {
  const { command, positionals, flags } = parseArgs(process.argv.slice(2));
  if (!command || command === 'help' || flags.help) {
    printHelp();
    process.exit(0);
  }

  const dir = getStringFlag(flags, 'dir') || '.liteclient';
  const format = (getStringFlag(flags, 'format') || 'text').toLowerCase() as CliOutputFormat;
  if (!['text', 'json', 'junit'].includes(format)) {
    throw new CliConfigError(`Unsupported --format "${format}". Use text, json, or junit.`);
  }

  if (command === 'list') {
    const report = await listWorkspace(dir);
    console.log(format === 'json' ? JSON.stringify(report, null, 2) : formatListText(report));
    return;
  }

  if (command === 'curl') {
    const [collection, request] = positionals;
    if (!collection || !request) {
      throw new CliConfigError('Usage: liteclient curl <collection> <request> [--dir .liteclient]');
    }
    const cmd = await exportRequestAsCurl(dir, collection, request);
    console.log(cmd);
    return;
  }

  if (command === 'run') {
    const [collection] = positionals;
    if (!collection) {
      throw new CliConfigError('Usage: liteclient run <collection> [--env <name>] [--read-only] [--format json]');
    }

    const allowlistRaw = getStringFlag(flags, 'env-allowlist');
    const delayRaw = getStringFlag(flags, 'delay-ms');
    const timeoutRaw = getStringFlag(flags, 'timeout-ms');

    const report = await runCollectionCli({
      dir,
      collectionNameOrId: collection,
      folderNameOrId: getStringFlag(flags, 'folder'),
      requestNameOrId: getStringFlag(flags, 'request'),
      envNameOrId: getStringFlag(flags, 'env'),
      envAllowlist: allowlistRaw ? allowlistRaw.split(',').map(s => s.trim()).filter(Boolean) : undefined,
      readOnly: Boolean(flags['read-only']),
      delayMs: delayRaw ? Number(delayRaw) : undefined,
      timeoutMs: timeoutRaw ? Number(timeoutRaw) : undefined,
      includeBody: Boolean(flags['include-body']),
    });

    if (format === 'json') {
      console.log(JSON.stringify(report, null, 2));
    } else if (format === 'junit') {
      console.log(formatRunJunit(report));
    } else {
      console.log(formatRunText(report));
    }

    if (report.summary.failed > 0) {
      process.exit(1);
    }
    return;
  }

  throw new CliConfigError(`Unknown command "${command}". Run "liteclient --help" for usage.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(err instanceof CliConfigError ? 2 : 1);
});
