import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { searchconsole_v1 } from 'googleapis';
import { z } from 'zod';
import {
  formatSearchAnalytics,
  formatSitemaps,
  formatUrlInspection,
  formatError,
} from '../utils/formatting.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

type SearchConsoleClient = searchconsole_v1.Searchconsole;

/**
 * Registers all Google Search Console tools on the MCP server.
 */
export function registerSearchConsoleTools(
  server: McpServer,
  searchConsoleClient: SearchConsoleClient,
): void {

  // ─── gsc_search_analytics ─────────────────────────────────────────────────
  server.tool(
    'gsc_search_analytics',
    'Query Google Search Console search analytics data. Returns clicks, impressions, CTR, ' +
    'and average position. Can be broken down by query, page, country, device, or date.',
    {
      siteUrl: z.string().describe(
        'Site URL as registered in Search Console. ' +
        'Use full URL for URL-prefix properties (e.g. "https://example.com/") ' +
        'or "sc-domain:example.com" for domain properties.'
      ),
      startDate: z.string().describe('Start date in YYYY-MM-DD format'),
      endDate: z.string().describe('End date in YYYY-MM-DD format'),
      dimensions: z.array(
        z.enum(['query', 'page', 'country', 'device', 'date', 'searchAppearance'])
      ).optional().default(['query']).describe(
        'Dimensions to group by (default: ["query"])'
      ),
      rowLimit: z.number().optional().default(100).describe(
        'Maximum rows to return (default: 100, max: 25000)'
      ),
      startRow: z.number().optional().default(0).describe('Starting row for pagination'),
      type: z.enum(['web', 'image', 'video', 'news', 'discover', 'googleNews']).optional().default('web').describe(
        'Search type filter (default: "web")'
      ),
      dimensionFilterGroups: z.array(z.object({
        groupType: z.enum(['and']).optional().default('and'),
        filters: z.array(z.object({
          dimension: z.string(),
          operator: z.enum(['equals', 'notEquals', 'contains', 'notContains', 'includingRegex', 'excludingRegex']).optional().default('contains'),
          expression: z.string(),
        })),
      })).optional().describe(
        'Filter groups to narrow results. Example: [{"filters":[{"dimension":"query","operator":"contains","expression":"keyword"}]}]'
      ),
      dataState: z.enum(['all', 'final']).optional().default('all').describe(
        'Data freshness: "all" includes fresh data, "final" only verified data'
      ),
    },
    async (args): Promise<CallToolResult> => {
      try {
        const response = await searchConsoleClient.searchanalytics.query({
          siteUrl: args.siteUrl,
          requestBody: {
            startDate: args.startDate,
            endDate: args.endDate,
            dimensions: args.dimensions,
            rowLimit: args.rowLimit,
            startRow: args.startRow,
            type: args.type,
            dimensionFilterGroups: args.dimensionFilterGroups,
            dataState: args.dataState,
          },
        });

        const text = formatSearchAnalytics(response.data.rows, args.dimensions ?? ['query']);
        const rowCount = response.data.rows?.length ?? 0;

        return {
          content: [{
            type: 'text',
            text: `Search Analytics (${rowCount} rows, ${args.startDate} to ${args.endDate}):\n\n${text}`,
          }],
        };
      } catch (error) {
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    },
  );

  // ─── gsc_list_sitemaps ────────────────────────────────────────────────────
  server.tool(
    'gsc_list_sitemaps',
    'List all sitemaps submitted to Google Search Console for a site.',
    {
      siteUrl: z.string().describe('Site URL as registered in Search Console'),
    },
    async (args): Promise<CallToolResult> => {
      try {
        const response = await searchConsoleClient.sitemaps.list({
          siteUrl: args.siteUrl,
        });

        const text = formatSitemaps(response.data.sitemap);
        return {
          content: [{
            type: 'text',
            text: `Sitemaps for ${args.siteUrl}:\n\n${text}`,
          }],
        };
      } catch (error) {
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    },
  );

  // ─── gsc_get_sitemap ──────────────────────────────────────────────────────
  server.tool(
    'gsc_get_sitemap',
    'Get detailed information about a specific sitemap.',
    {
      siteUrl: z.string().describe('Site URL as registered in Search Console'),
      feedpath: z.string().describe('Full URL of the sitemap (e.g. "https://example.com/sitemap.xml")'),
    },
    async (args): Promise<CallToolResult> => {
      try {
        const response = await searchConsoleClient.sitemaps.get({
          siteUrl: args.siteUrl,
          feedpath: args.feedpath,
        });

        const text = formatSitemaps(response.data ? [response.data] : []);
        return {
          content: [{
            type: 'text',
            text: `Sitemap details for ${args.feedpath}:\n\n${text}`,
          }],
        };
      } catch (error) {
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    },
  );

  // ─── gsc_inspect_url ──────────────────────────────────────────────────────
  server.tool(
    'gsc_inspect_url',
    'Inspect a URL in Google Search Console. Returns indexing status, ' +
    'crawl info, mobile usability, and rich results status. Note: daily quotas apply.',
    {
      siteUrl: z.string().describe('Site URL as registered in Search Console'),
      inspectionUrl: z.string().describe('The fully-qualified URL to inspect'),
      languageCode: z.string().optional().default('en-US').describe('Language code for the response'),
    },
    async (args): Promise<CallToolResult> => {
      try {
        const response = await searchConsoleClient.urlInspection.index.inspect({
          requestBody: {
            inspectionUrl: args.inspectionUrl,
            siteUrl: args.siteUrl,
            languageCode: args.languageCode,
          },
        });

        const text = formatUrlInspection(
          response.data.inspectionResult as Record<string, unknown> | null
        );
        return {
          content: [{
            type: 'text',
            text: `URL Inspection for ${args.inspectionUrl}:\n\n${text}`,
          }],
        };
      } catch (error) {
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    },
  );

  // ─── gsc_list_sites ───────────────────────────────────────────────────────
  server.tool(
    'gsc_list_sites',
    'List all sites the service account has access to in Google Search Console.',
    {},
    async (): Promise<CallToolResult> => {
      try {
        const response = await searchConsoleClient.sites.list({});
        const sites = response.data.siteEntry ?? [];

        if (sites.length === 0) {
          return {
            content: [{
              type: 'text',
              text: 'No sites found. Make sure the service account email has been added as a user in Search Console.',
            }],
          };
        }

        const lines = sites.map(s =>
          `${s.siteUrl} — Permission: ${s.permissionLevel}`
        );

        return {
          content: [{
            type: 'text',
            text: `Sites accessible by this service account (${sites.length}):\n\n${lines.join('\n')}`,
          }],
        };
      } catch (error) {
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    },
  );

  // ─── gsc_top_queries ──────────────────────────────────────────────────────
  server.tool(
    'gsc_top_queries',
    'Get top search queries by clicks for a site. A convenient shortcut for common analysis.',
    {
      siteUrl: z.string().describe('Site URL as registered in Search Console'),
      startDate: z.string().optional().default(getDefaultStartDate()).describe('Start date (default: 30 days ago)'),
      endDate: z.string().optional().default(getDefaultEndDate()).describe('End date (default: today)'),
      limit: z.number().optional().default(25).describe('Number of top queries to return (default: 25)'),
    },
    async (args): Promise<CallToolResult> => {
      try {
        const response = await searchConsoleClient.searchanalytics.query({
          siteUrl: args.siteUrl,
          requestBody: {
            startDate: args.startDate,
            endDate: args.endDate,
            dimensions: ['query'],
            rowLimit: args.limit,
            type: 'web',
          },
        });

        const text = formatSearchAnalytics(response.data.rows, ['query']);
        return {
          content: [{
            type: 'text',
            text: `Top Search Queries (${args.startDate} to ${args.endDate}):\n\n${text}`,
          }],
        };
      } catch (error) {
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    },
  );

  // ─── gsc_top_pages ────────────────────────────────────────────────────────
  server.tool(
    'gsc_top_pages',
    'Get top pages by clicks in Google Search for a site. A convenient shortcut.',
    {
      siteUrl: z.string().describe('Site URL as registered in Search Console'),
      startDate: z.string().optional().default(getDefaultStartDate()).describe('Start date (default: 30 days ago)'),
      endDate: z.string().optional().default(getDefaultEndDate()).describe('End date (default: today)'),
      limit: z.number().optional().default(25).describe('Number of top pages to return (default: 25)'),
    },
    async (args): Promise<CallToolResult> => {
      try {
        const response = await searchConsoleClient.searchanalytics.query({
          siteUrl: args.siteUrl,
          requestBody: {
            startDate: args.startDate,
            endDate: args.endDate,
            dimensions: ['page'],
            rowLimit: args.limit,
            type: 'web',
          },
        });

        const text = formatSearchAnalytics(response.data.rows, ['page']);
        return {
          content: [{
            type: 'text',
            text: `Top Pages in Search (${args.startDate} to ${args.endDate}):\n\n${text}`,
          }],
        };
      } catch (error) {
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    },
  );
}

/**
 * Helper: Get a default start date (30 days ago) in YYYY-MM-DD format.
 */
function getDefaultStartDate(): string {
  const d = new Date();
  d.setDate(d.getDate() - 30);
  return d.toISOString().split('T')[0];
}

/**
 * Helper: Get default end date (today) in YYYY-MM-DD format.
 */
function getDefaultEndDate(): string {
  return new Date().toISOString().split('T')[0];
}
