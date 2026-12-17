let parquet = null;
try {
  parquet = require('parquetjs-lite');
} catch (e) {
  // Parquet module not installed yet in container environment
}

const fs = require('fs');
const path = require('path');
const os = require('os');

const isParquetAvailable = Boolean(parquet && parquet.ParquetSchema && parquet.ParquetWriter);

/**
 * Common schema for Operations Parquet files.
 */
const operationsSchema = isParquetAvailable
  ? new parquet.ParquetSchema({
      timestamp: { type: 'INT64' },
      timestamp_iso: { type: 'UTF8' },
      namespace: { type: 'UTF8' },
      pod: { type: 'UTF8' },
      container: { type: 'UTF8' },
      status: { type: 'UTF8' },
      uptime_seconds: { type: 'DOUBLE' },
      restart_count: { type: 'INT64' },
      error_count: { type: 'INT64' },
      cpu_usage_cores: { type: 'DOUBLE' },
      memory_usage_bytes: { type: 'DOUBLE' },
      vulnerabilities_critical: { type: 'INT64' },
      vulnerabilities_high: { type: 'INT64' },
      vulnerabilities_medium: { type: 'INT64' },
      vulnerabilities_low: { type: 'INT64' },
      image_version: { type: 'UTF8', optional: true },
      is_ready: { type: 'BOOLEAN', optional: true },
      avg_response_time_ms: { type: 'DOUBLE', optional: true },
      egress_bytes: { type: 'DOUBLE', optional: true },
      jupyter_user: { type: 'UTF8', optional: true },
      cpu_request: { type: 'UTF8', optional: true },
      cpu_limit: { type: 'UTF8', optional: true },
      memory_request: { type: 'UTF8', optional: true },
      memory_limit: { type: 'UTF8', optional: true },
      gpu_limit: { type: 'UTF8', optional: true }
    })
  : null;

/**
 * Common schema for Analytics Parquet files.
 */
const analyticsSchema = isParquetAvailable
  ? new parquet.ParquetSchema({
      timestamp: { type: 'INT64' },
      timestamp_iso: { type: 'UTF8' },
      namespace: { type: 'UTF8' },
      app_type: { type: 'UTF8' },
      endpoint: { type: 'UTF8' },
      method: { type: 'UTF8' },
      status_code: { type: 'INT64' },
      request_count: { type: 'INT64' },
      event_category: { type: 'UTF8' },
      event_action: { type: 'UTF8' },
      event_name: { type: 'UTF8' },
      details_json: { type: 'UTF8' }
    })
  : null;

/**
 * Common schema for Argo Workflows Parquet files.
 */
const workflowsSchema = isParquetAvailable
  ? new parquet.ParquetSchema({
      timestamp: { type: 'INT64' },
      timestamp_iso: { type: 'UTF8' },
      namespace: { type: 'UTF8' },
      name: { type: 'UTF8' },
      user: { type: 'UTF8' },
      phase: { type: 'UTF8' },
      progress: { type: 'UTF8' },
      started_at: { type: 'UTF8', optional: true },
      finished_at: { type: 'UTF8', optional: true },
      duration_seconds: { type: 'DOUBLE' },
      cpu_duration_seconds: { type: 'DOUBLE' },
      memory_duration_bytes: { type: 'DOUBLE' },
      details_json: { type: 'UTF8', optional: true }
    })
  : null;

/**
 * Common schema for STAC Collections Parquet files.
 */
const collectionsSchema = isParquetAvailable
  ? new parquet.ParquetSchema({
      timestamp: { type: 'INT64' },
      timestamp_iso: { type: 'UTF8' },
      namespace: { type: 'UTF8' },
      collection_id: { type: 'UTF8' },
      title: { type: 'UTF8', optional: true },
      managed: { type: 'BOOLEAN' },
      in_external_catalog: { type: 'BOOLEAN' },
      item_count: { type: 'INT64' },
      items_added: { type: 'INT64' },
      updates: { type: 'INT64' },
      deletions: { type: 'INT64' },
      total_managed_collections: { type: 'INT64', optional: true },
      total_external_collections: { type: 'INT64', optional: true },
      details_json: { type: 'UTF8', optional: true }
    })
  : null;

/**
 * Writes an array of records to a Parquet buffer using the provided schema.
 * @param {parquet.ParquetSchema} schema 
 * @param {Array<Object>} records 
 * @returns {Promise<Buffer>}
 */
async function recordsToParquetBuffer(schema, records) {
  if (!isParquetAvailable) {
    throw new Error("Parquet writer module ('parquetjs-lite') is not installed in this environment. Run 'npm install' in services/api to enable cold Parquet archiving.");
  }
  const tmpFile = path.join(os.tmpdir(), `parquet-${Date.now()}-${Math.random().toString(36).slice(2)}.parquet`);
  try {
    const writer = await parquet.ParquetWriter.openFile(schema, tmpFile);
    for (const record of records) {
      await writer.appendRow(record);
    }
    await writer.close();
    const buffer = await fs.promises.readFile(tmpFile);
    return buffer;
  } finally {
    if (fs.existsSync(tmpFile)) {
      try {
        await fs.promises.unlink(tmpFile);
      } catch (e) {
        // ignore unlink error
      }
    }
  }
}

module.exports = {
  isParquetAvailable,
  operationsSchema,
  analyticsSchema,
  workflowsSchema,
  collectionsSchema,
  recordsToParquetBuffer
};
