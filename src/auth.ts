import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { BetaAnalyticsDataClient } from '@google-analytics/data';
import { google } from 'googleapis';

export interface AuthConfig {
  keyFilePath: string;
}

/**
 * Resolves the path to the service account key file.
 * Priority:
 *   1. --key-file CLI arg
 *   2. GOOGLE_CREDENTIALS_JSON env var (JSON string → temp file)
 *   3. GOOGLE_APPLICATION_CREDENTIALS env var (file path)
 *   4. null (use Application Default Credentials, e.g. on Cloud Run)
 */
export function resolveKeyFilePath(): string | null {
  // 1. Check CLI args for --key-file
  const args = process.argv;
  const keyFileArgIndex = args.indexOf('--key-file');
  if (keyFileArgIndex !== -1 && args[keyFileArgIndex + 1]) {
    return resolve(args[keyFileArgIndex + 1]);
  }

  // 2. Check for inline JSON credentials (useful for containers / CI)
  const credentialsJson = process.env.GOOGLE_CREDENTIALS_JSON;
  if (credentialsJson) {
    try {
      // Validate it's valid JSON
      JSON.parse(credentialsJson);
      const tmpDir = mkdtempSync(join(tmpdir(), 'mcp-sa-'));
      const tmpPath = join(tmpDir, 'credentials.json');
      writeFileSync(tmpPath, credentialsJson, { mode: 0o600 });
      return tmpPath;
    } catch {
      throw new Error('GOOGLE_CREDENTIALS_JSON contains invalid JSON');
    }
  }

  // 3. Fall back to file path environment variable
  const envPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (envPath) {
    return resolve(envPath);
  }

  // 4. No explicit credentials — use Application Default Credentials (Cloud Run, GCE, etc.)
  return null;
}

/**
 * Validates that the key file exists and has the expected structure.
 */
function validateKeyFile(keyFilePath: string): void {
  try {
    const content = readFileSync(keyFilePath, 'utf-8');
    const key = JSON.parse(content);
    if (!key.client_email || !key.private_key) {
      throw new Error('Key file is missing required fields (client_email, private_key)');
    }
  } catch (err) {
    if (err instanceof SyntaxError) {
      throw new Error(`Invalid JSON in key file: ${keyFilePath}`);
    }
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`Key file not found: ${keyFilePath}`);
    }
    throw err;
  }
}

/**
 * Creates a Google Analytics Data API client.
 * Uses the key file if provided, otherwise falls back to ADC.
 */
export function createAnalyticsClient(keyFilePath: string | null): BetaAnalyticsDataClient {
  if (keyFilePath) {
    validateKeyFile(keyFilePath);
    return new BetaAnalyticsDataClient({ keyFilename: keyFilePath });
  }
  // Application Default Credentials (Cloud Run service account, etc.)
  return new BetaAnalyticsDataClient();
}

/**
 * Creates a Google Search Console API client.
 * Uses the key file if provided, otherwise falls back to ADC.
 */
export function createSearchConsoleClient(keyFilePath: string | null) {
  if (keyFilePath) {
    validateKeyFile(keyFilePath);
    const auth = new google.auth.GoogleAuth({
      keyFile: keyFilePath,
      scopes: [
        'https://www.googleapis.com/auth/webmasters.readonly',
        'https://www.googleapis.com/auth/webmasters',
      ],
    });
    return google.searchconsole({ version: 'v1', auth });
  }

  // Application Default Credentials
  const auth = new google.auth.GoogleAuth({
    scopes: [
      'https://www.googleapis.com/auth/webmasters.readonly',
      'https://www.googleapis.com/auth/webmasters',
    ],
  });
  return google.searchconsole({ version: 'v1', auth });
}

/**
 * Resolves the GA4 property ID from tool args or server-level config.
 * Priority: tool argument > GA4_PROPERTY_ID env var > --property-id CLI arg
 */
export function resolvePropertyId(toolArg?: string): string {
  if (toolArg) return toolArg;

  const envId = process.env.GA4_PROPERTY_ID;
  if (envId) return envId;

  const args = process.argv;
  const propArgIndex = args.indexOf('--property-id');
  if (propArgIndex !== -1 && args[propArgIndex + 1]) {
    return args[propArgIndex + 1];
  }

  throw new Error(
    'No GA4 Property ID provided. Supply it via:\n' +
    '  tool argument (propertyId)\n' +
    '  GA4_PROPERTY_ID environment variable\n' +
    '  --property-id <id> CLI argument'
  );
}
