import type { google } from '@google-analytics/data/build/protos/protos.js';

type IRow = google.analytics.data.v1beta.IRow;
type IMetricHeader = google.analytics.data.v1beta.IMetricHeader;
type IDimensionHeader = google.analytics.data.v1beta.IDimensionHeader;

/**
 * Formats a GA4 report response into a readable text table.
 */
export function formatGA4Report(
  rows: IRow[] | null | undefined,
  dimensionHeaders: IDimensionHeader[] | null | undefined,
  metricHeaders: IMetricHeader[] | null | undefined,
): string {
  if (!rows || rows.length === 0) {
    return 'No data found for the specified query.';
  }

  const dimNames = (dimensionHeaders ?? []).map(h => h.name ?? 'unknown');
  const metNames = (metricHeaders ?? []).map(h => h.name ?? 'unknown');
  const headers = [...dimNames, ...metNames];

  const tableRows = rows.map(row => {
    const dims = (row.dimensionValues ?? []).map(v => v.value ?? '');
    const mets = (row.metricValues ?? []).map(v => v.value ?? '');
    return [...dims, ...mets];
  });

  return formatTable(headers, tableRows);
}

/**
 * Formats Search Console search analytics rows into a readable text table.
 */
export function formatSearchAnalytics(
  rows: Array<{
    keys?: string[] | null;
    clicks?: number | null;
    impressions?: number | null;
    ctr?: number | null;
    position?: number | null;
  }> | null | undefined,
  dimensions: string[],
): string {
  if (!rows || rows.length === 0) {
    return 'No search analytics data found for the specified query.';
  }

  const metricHeaders = ['clicks', 'impressions', 'ctr', 'position'];
  const headers = [...dimensions, ...metricHeaders];

  const tableRows = rows.map(row => {
    const keys = row.keys ?? [];
    return [
      ...keys,
      String(row.clicks ?? 0),
      String(row.impressions ?? 0),
      (row.ctr ?? 0).toFixed(6),
      (row.position ?? 0).toFixed(1),
    ];
  });

  return formatTable(headers, tableRows);
}

/**
 * Format a simple text table from headers and rows.
 */
function formatTable(headers: string[], rows: string[][]): string {
  // Calculate column widths
  const colWidths = headers.map((h, i) => {
    const maxDataWidth = rows.reduce((max, row) => Math.max(max, (row[i] ?? '').length), 0);
    return Math.max(h.length, maxDataWidth);
  });

  // Build header line
  const headerLine = headers.map((h, i) => h.padEnd(colWidths[i])).join(' | ');
  const separatorLine = colWidths.map(w => '-'.repeat(w)).join('-+-');

  // Build data lines
  const dataLines = rows.map(row =>
    row.map((val, i) => (val ?? '').padEnd(colWidths[i])).join(' | ')
  );

  return [headerLine, separatorLine, ...dataLines].join('\n');
}

/**
 * Formats a sitemap list response.
 */
export function formatSitemaps(
  sitemaps: Array<{
    path?: string | null;
    lastSubmitted?: string | null;
    isPending?: boolean | null;
    isSitemapsIndex?: boolean | null;
    lastDownloaded?: string | null;
    warnings?: string | null;
    errors?: string | null;
    contents?: Array<{
      type?: string | null;
      submitted?: string | null;
      indexed?: string | null;
    }> | null;
  }> | null | undefined,
): string {
  if (!sitemaps || sitemaps.length === 0) {
    return 'No sitemaps found for this site.';
  }

  const lines = sitemaps.map(s => {
    const parts = [`Path: ${s.path ?? 'unknown'}`];
    if (s.lastSubmitted) parts.push(`Last Submitted: ${s.lastSubmitted}`);
    if (s.lastDownloaded) parts.push(`Last Downloaded: ${s.lastDownloaded}`);
    if (s.isPending !== null && s.isPending !== undefined) parts.push(`Pending: ${s.isPending}`);
    if (s.isSitemapsIndex !== null && s.isSitemapsIndex !== undefined) parts.push(`Index: ${s.isSitemapsIndex}`);
    if (s.errors) parts.push(`Errors: ${s.errors}`);
    if (s.warnings) parts.push(`Warnings: ${s.warnings}`);
    if (s.contents && s.contents.length > 0) {
      parts.push('Contents:');
      for (const c of s.contents) {
        parts.push(`  - Type: ${c.type ?? 'unknown'}, Submitted: ${c.submitted ?? '?'}, Indexed: ${c.indexed ?? '?'}`);
      }
    }
    return parts.join('\n  ');
  });

  return lines.join('\n\n');
}

/**
 * Formats a URL inspection result.
 */
export function formatUrlInspection(result: Record<string, unknown> | null | undefined): string {
  if (!result) {
    return 'No inspection result returned.';
  }
  return JSON.stringify(result, null, 2);
}

/**
 * Formats an error into a user-friendly message.
 */
export function formatError(error: unknown): string {
  if (error instanceof Error) {
    return `Error: ${error.message}`;
  }
  return `Error: ${String(error)}`;
}
