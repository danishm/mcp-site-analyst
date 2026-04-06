import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { BetaAnalyticsDataClient } from '@google-analytics/data';
import { z } from 'zod';
import { resolvePropertyId } from '../auth.js';
import { formatGA4Report, formatError } from '../utils/formatting.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/**
 * Registers all Google Analytics (GA4) tools on the MCP server.
 */
export function registerAnalyticsTools(
  server: McpServer,
  analyticsClient: BetaAnalyticsDataClient,
): void {

  // ─── ga4_run_report ───────────────────────────────────────────────────────
  server.tool(
    'ga4_run_report',
    'Run a custom GA4 report with flexible dimensions, metrics, and date ranges. ' +
    'Use ga4_get_metadata to discover available dimensions and metrics first.',
    {
      propertyId: z.string().optional().describe(
        'GA4 Property ID (numeric). If omitted, uses server-configured default.'
      ),
      startDate: z.string().describe(
        'Start date in YYYY-MM-DD format, or relative: "today", "yesterday", "7daysAgo", "30daysAgo"'
      ),
      endDate: z.string().describe(
        'End date in YYYY-MM-DD format, or relative: "today", "yesterday"'
      ),
      dimensions: z.array(z.string()).optional().describe(
        'Dimension names, e.g. ["city", "country", "pagePath", "sessionSource"]'
      ),
      metrics: z.array(z.string()).describe(
        'Metric names, e.g. ["activeUsers", "sessions", "screenPageViews", "bounceRate"]'
      ),
      limit: z.number().optional().default(100).describe(
        'Maximum number of rows to return (default: 100, max: 100000)'
      ),
      offset: z.number().optional().default(0).describe(
        'Row offset for pagination (default: 0)'
      ),
      dimensionFilter: z.string().optional().describe(
        'JSON string of a dimension filter expression. Example: {"filter":{"fieldName":"country","stringFilter":{"value":"United States"}}}'
      ),
      metricFilter: z.string().optional().describe(
        'JSON string of a metric filter expression. Example: {"filter":{"fieldName":"activeUsers","numericFilter":{"operation":"GREATER_THAN","value":{"int64Value":"10"}}}}'
      ),
      orderBys: z.array(z.object({
        dimension: z.object({ dimensionName: z.string(), orderType: z.string().optional() }).optional(),
        metric: z.object({ metricName: z.string() }).optional(),
        desc: z.boolean().optional(),
      })).optional().describe('Order-by specifications'),
    },
    async (args): Promise<CallToolResult> => {
      try {
        const propId = resolvePropertyId(args.propertyId);
        const [response] = await analyticsClient.runReport({
          property: `properties/${propId}`,
          dateRanges: [{ startDate: args.startDate, endDate: args.endDate }],
          dimensions: (args.dimensions ?? []).map(name => ({ name })),
          metrics: args.metrics.map(name => ({ name })),
          limit: args.limit,
          offset: args.offset,
          dimensionFilter: args.dimensionFilter ? JSON.parse(args.dimensionFilter) : undefined,
          metricFilter: args.metricFilter ? JSON.parse(args.metricFilter) : undefined,
          orderBys: args.orderBys?.map(ob => ({
            dimension: ob.dimension ? { dimensionName: ob.dimension.dimensionName, orderType: ob.dimension.orderType as number | undefined } : undefined,
            metric: ob.metric ? { metricName: ob.metric.metricName } : undefined,
            desc: ob.desc,
          })),
        });

        const text = formatGA4Report(
          response.rows,
          response.dimensionHeaders,
          response.metricHeaders,
        );
        const rowCount = response.rowCount ?? response.rows?.length ?? 0;

        return {
          content: [{
            type: 'text',
            text: `GA4 Report (${rowCount} total rows, showing ${response.rows?.length ?? 0}):\n\n${text}`,
          }],
        };
      } catch (error) {
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    },
  );

  // ─── ga4_realtime_report ──────────────────────────────────────────────────
  server.tool(
    'ga4_realtime_report',
    'Get real-time active users and metrics from GA4. Shows data from the last 30 minutes.',
    {
      propertyId: z.string().optional().describe(
        'GA4 Property ID. If omitted, uses server-configured default.'
      ),
      dimensions: z.array(z.string()).optional().describe(
        'Realtime dimension names, e.g. ["city", "country", "unifiedScreenName"]'
      ),
      metrics: z.array(z.string()).optional().default(['activeUsers']).describe(
        'Realtime metric names, e.g. ["activeUsers", "screenPageViews"]'
      ),
      limit: z.number().optional().default(100).describe('Maximum rows to return'),
    },
    async (args): Promise<CallToolResult> => {
      try {
        const propId = resolvePropertyId(args.propertyId);
        const [response] = await analyticsClient.runRealtimeReport({
          property: `properties/${propId}`,
          dimensions: (args.dimensions ?? []).map(name => ({ name })),
          metrics: (args.metrics ?? ['activeUsers']).map(name => ({ name })),
          limit: args.limit,
        });

        const text = formatGA4Report(
          response.rows,
          response.dimensionHeaders,
          response.metricHeaders,
        );

        return {
          content: [{
            type: 'text',
            text: `GA4 Realtime Report:\n\n${text}`,
          }],
        };
      } catch (error) {
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    },
  );

  // ─── ga4_get_metadata ─────────────────────────────────────────────────────
  server.tool(
    'ga4_get_metadata',
    'List all available dimensions and metrics for a GA4 property. ' +
    'Use this to discover what fields are available before running reports.',
    {
      propertyId: z.string().optional().describe(
        'GA4 Property ID. Use "0" to get common metadata across all properties.'
      ),
      filter: z.string().optional().describe(
        'Optional text filter to search dimension/metric names (case-insensitive)'
      ),
    },
    async (args): Promise<CallToolResult> => {
      try {
        const propId = args.propertyId ?? '0';
        const [response] = await analyticsClient.getMetadata({
          name: `properties/${propId}/metadata`,
        });

        const filterLower = args.filter?.toLowerCase();

        let dimensions = (response.dimensions ?? []).map(d => ({
          apiName: d.apiName ?? '',
          uiName: d.uiName ?? '',
          description: d.description ?? '',
          category: d.category ?? '',
        }));

        let metrics = (response.metrics ?? []).map(m => ({
          apiName: m.apiName ?? '',
          uiName: m.uiName ?? '',
          description: m.description ?? '',
          category: m.category ?? '',
          type: m.type ?? '',
        }));

        if (filterLower) {
          dimensions = dimensions.filter(d =>
            d.apiName.toLowerCase().includes(filterLower) ||
            d.uiName.toLowerCase().includes(filterLower) ||
            d.description.toLowerCase().includes(filterLower)
          );
          metrics = metrics.filter(m =>
            m.apiName.toLowerCase().includes(filterLower) ||
            m.uiName.toLowerCase().includes(filterLower) ||
            m.description.toLowerCase().includes(filterLower)
          );
        }

        const dimText = dimensions.length > 0
          ? dimensions.map(d => `  ${d.apiName} — ${d.uiName} (${d.category}): ${d.description}`).join('\n')
          : '  (none found)';
        const metText = metrics.length > 0
          ? metrics.map(m => `  ${m.apiName} — ${m.uiName} [${m.type}] (${m.category}): ${m.description}`).join('\n')
          : '  (none found)';

        return {
          content: [{
            type: 'text',
            text: `Dimensions (${dimensions.length}):\n${dimText}\n\nMetrics (${metrics.length}):\n${metText}`,
          }],
        };
      } catch (error) {
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    },
  );

  // ─── ga4_top_pages ────────────────────────────────────────────────────────
  server.tool(
    'ga4_top_pages',
    'Get the top pages by page views for a GA4 property. ' +
    'A convenient shortcut for a common report.',
    {
      propertyId: z.string().optional().describe('GA4 Property ID'),
      startDate: z.string().optional().default('30daysAgo').describe('Start date (default: 30daysAgo)'),
      endDate: z.string().optional().default('today').describe('End date (default: today)'),
      limit: z.number().optional().default(20).describe('Number of top pages to return (default: 20)'),
    },
    async (args): Promise<CallToolResult> => {
      try {
        const propId = resolvePropertyId(args.propertyId);
        const [response] = await analyticsClient.runReport({
          property: `properties/${propId}`,
          dateRanges: [{ startDate: args.startDate, endDate: args.endDate }],
          dimensions: [{ name: 'pagePath' }, { name: 'pageTitle' }],
          metrics: [
            { name: 'screenPageViews' },
            { name: 'activeUsers' },
            { name: 'averageSessionDuration' },
            { name: 'bounceRate' },
          ],
          orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
          limit: args.limit,
        });

        const text = formatGA4Report(response.rows, response.dimensionHeaders, response.metricHeaders);
        return {
          content: [{
            type: 'text',
            text: `Top Pages (${args.startDate} to ${args.endDate}):\n\n${text}`,
          }],
        };
      } catch (error) {
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    },
  );

  // ─── ga4_top_traffic_sources ──────────────────────────────────────────────
  server.tool(
    'ga4_top_traffic_sources',
    'Get top traffic sources for a GA4 property, broken down by source/medium.',
    {
      propertyId: z.string().optional().describe('GA4 Property ID'),
      startDate: z.string().optional().default('30daysAgo').describe('Start date (default: 30daysAgo)'),
      endDate: z.string().optional().default('today').describe('End date (default: today)'),
      limit: z.number().optional().default(20).describe('Number of sources to return (default: 20)'),
    },
    async (args): Promise<CallToolResult> => {
      try {
        const propId = resolvePropertyId(args.propertyId);
        const [response] = await analyticsClient.runReport({
          property: `properties/${propId}`,
          dateRanges: [{ startDate: args.startDate, endDate: args.endDate }],
          dimensions: [{ name: 'sessionSource' }, { name: 'sessionMedium' }],
          metrics: [
            { name: 'sessions' },
            { name: 'activeUsers' },
            { name: 'bounceRate' },
            { name: 'averageSessionDuration' },
          ],
          orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
          limit: args.limit,
        });

        const text = formatGA4Report(response.rows, response.dimensionHeaders, response.metricHeaders);
        return {
          content: [{
            type: 'text',
            text: `Top Traffic Sources (${args.startDate} to ${args.endDate}):\n\n${text}`,
          }],
        };
      } catch (error) {
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    },
  );

  // ─── ga4_user_demographics ────────────────────────────────────────────────
  server.tool(
    'ga4_user_demographics',
    'Get user demographics breakdown (country, city, or language) for a GA4 property.',
    {
      propertyId: z.string().optional().describe('GA4 Property ID'),
      startDate: z.string().optional().default('30daysAgo').describe('Start date (default: 30daysAgo)'),
      endDate: z.string().optional().default('today').describe('End date (default: today)'),
      dimension: z.enum(['country', 'city', 'language']).optional().default('country').describe(
        'Demographic dimension to break down by (default: country)'
      ),
      limit: z.number().optional().default(20).describe('Number of results to return (default: 20)'),
    },
    async (args): Promise<CallToolResult> => {
      try {
        const propId = resolvePropertyId(args.propertyId);
        const [response] = await analyticsClient.runReport({
          property: `properties/${propId}`,
          dateRanges: [{ startDate: args.startDate, endDate: args.endDate }],
          dimensions: [{ name: args.dimension ?? 'country' }],
          metrics: [
            { name: 'activeUsers' },
            { name: 'sessions' },
            { name: 'screenPageViews' },
          ],
          orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
          limit: args.limit,
        });

        const text = formatGA4Report(response.rows, response.dimensionHeaders, response.metricHeaders);
        return {
          content: [{
            type: 'text',
            text: `User Demographics by ${args.dimension} (${args.startDate} to ${args.endDate}):\n\n${text}`,
          }],
        };
      } catch (error) {
        return { content: [{ type: 'text', text: formatError(error) }], isError: true };
      }
    },
  );
}
