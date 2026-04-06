#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import express, { Request, Response } from 'express';

import {
  resolveKeyFilePath,
  createAnalyticsClient,
  createSearchConsoleClient,
} from './auth.js';
import { authMiddleware } from './middleware/auth.js';
import { registerAnalyticsTools } from './tools/analytics.js';
import { registerSearchConsoleTools } from './tools/search-console.js';

const SERVER_NAME = 'site-analyst';
const SERVER_VERSION = '1.0.0';

/**
 * Determines the transport mode from CLI args or environment.
 * --http or --port <number> or PORT env var → HTTP mode
 * Default → stdio mode
 */
function getTransportMode(): { mode: 'stdio' } | { mode: 'http'; port: number; host: string } {
  const args = process.argv;
  const envPort = process.env.PORT;

  if (args.includes('--http') || args.includes('--port') || envPort) {
    // CLI --port takes priority over PORT env var
    const portArgIndex = args.indexOf('--port');
    let port = envPort ? parseInt(envPort, 10) : 3000;
    if (portArgIndex !== -1 && args[portArgIndex + 1]) {
      port = parseInt(args[portArgIndex + 1], 10);
    }
    if (isNaN(port)) {
      console.error(`Invalid port`);
      process.exit(1);
    }

    const host = process.env.HOST ?? '0.0.0.0';
    return { mode: 'http', port, host };
  }

  return { mode: 'stdio' };
}

/**
 * Creates a fresh McpServer instance with all tools registered.
 */
function createServer(keyFilePath: string | null): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      capabilities: { logging: {} },
      instructions:
        'This server provides access to Google Analytics (GA4) and Google Search Console data. ' +
        'Use ga4_get_metadata or gsc_list_sites to discover available properties and fields. ' +
        'For GA4 reports, use ga4_run_report for custom queries or the shortcut tools (ga4_top_pages, ' +
        'ga4_top_traffic_sources, ga4_user_demographics) for common analyses. ' +
        'For Search Console, use gsc_search_analytics for custom queries or the shortcuts ' +
        '(gsc_top_queries, gsc_top_pages) for common analyses.',
    },
  );

  // Create API clients
  const analyticsClient = createAnalyticsClient(keyFilePath);
  const searchConsoleClient = createSearchConsoleClient(keyFilePath);

  // Register tools
  registerAnalyticsTools(server, analyticsClient);
  registerSearchConsoleTools(server, searchConsoleClient);

  return server;
}

/**
 * Start the server in stdio mode (for Claude Desktop, Gemini CLI, etc.)
 */
async function startStdio(keyFilePath: string | null): Promise<void> {
  const server = createServer(keyFilePath);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`${SERVER_NAME} v${SERVER_VERSION} running on stdio`);

  process.on('SIGINT', async () => {
    await server.close();
    process.exit(0);
  });
}

/**
 * Start the server in stateless HTTP mode (Streamable HTTP).
 * Each request creates a fresh server+transport pair (stateless).
 */
async function startHttp(keyFilePath: string | null, port: number, host: string): Promise<void> {
  const app = express();
  app.use(express.json());

  // CORS headers for browser clients
  app.use((_req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization, Mcp-Session-Id');
    res.header('Access-Control-Expose-Headers', 'Mcp-Session-Id');
    next();
  });

  app.options('/mcp', (_req, res) => {
    res.status(204).end();
  });

  // Apply auth middleware to /mcp routes
  app.use('/mcp', authMiddleware);

  // Stateless: create a new server + transport per request
  app.post('/mcp', async (req: Request, res: Response) => {
    const server = createServer(keyFilePath);
    try {
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined, // stateless
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
      res.on('close', () => {
        transport.close();
        server.close();
      });
    } catch (error) {
      console.error('Error handling MCP request:', error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: 'Internal server error',
          },
          id: null,
        });
      }
    }
  });

  app.get('/mcp', (_req: Request, res: Response) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed. Use POST for stateless mode.' },
      id: null,
    });
  });

  app.delete('/mcp', (_req: Request, res: Response) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed. Stateless mode does not support sessions.' },
      id: null,
    });
  });

  // Health check (no auth required)
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', server: SERVER_NAME, version: SERVER_VERSION });
  });

  const httpServer = app.listen(port, host, () => {
    const authStatus = process.env.MCP_AUTH_TOKEN ? 'enabled' : 'disabled (set MCP_AUTH_TOKEN to enable)';
    console.error(`${SERVER_NAME} v${SERVER_VERSION} running on http://${host}:${port}/mcp`);
    console.error(`Health check: http://${host}:${port}/health`);
    console.error(`Authentication: ${authStatus}`);
  });

  process.on('SIGINT', async () => {
    console.error('Shutting down...');
    httpServer.close();
    process.exit(0);
  });
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  try {
    const keyFilePath = resolveKeyFilePath();
    const transport = getTransportMode();

    if (keyFilePath) {
      console.error(`Using credentials from: ${keyFilePath}`);
    } else {
      console.error('Using Application Default Credentials');
    }

    if (transport.mode === 'http') {
      await startHttp(keyFilePath, transport.port, transport.host);
    } else {
      await startStdio(keyFilePath);
    }
  } catch (error) {
    console.error(`Failed to start ${SERVER_NAME}:`, error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

main();
