const test = require('node:test');
const assert = require('node:assert');
const parquet = require('parquetjs-lite');
const { operationsSchema, analyticsSchema, workflowsSchema, collectionsSchema, recordsToParquetBuffer } = require('./parquetHelper');

test('recordsToParquetBuffer successfully converts operations records to valid parquet buffer', async () => {
  const records = [
    {
      timestamp: Date.now(),
      timestamp_iso: new Date().toISOString(),
      namespace: 'test-ns',
      pod: 'pod-1',
      container: 'c1',
      status: 'Running',
      uptime_seconds: 3600.5,
      restart_count: 0,
      error_count: 2,
      cpu_usage_cores: 0.25,
      memory_usage_bytes: 524288000,
      vulnerabilities_critical: 0,
      vulnerabilities_high: 1,
      vulnerabilities_medium: 3,
      vulnerabilities_low: 5,
      image_version: 'ghcr.io/eoxhub/test:v1.2.3',
      is_ready: true,
      avg_response_time_ms: 45.8,
      egress_bytes: 10485760
    }
  ];

  const buffer = await recordsToParquetBuffer(operationsSchema, records);
  assert.ok(buffer);
  assert.ok(buffer.length > 0);
  assert.strictEqual(buffer.slice(0, 4).toString(), 'PAR1');
});

test('recordsToParquetBuffer successfully converts analytics records to valid parquet buffer', async () => {
  const records = [
    {
      timestamp: Date.now(),
      timestamp_iso: new Date().toISOString(),
      namespace: 'test-ns',
      app_type: 'eoapi-stac',
      endpoint: '/collections',
      method: 'GET',
      status_code: 200,
      request_count: 42,
      event_category: 'api',
      event_action: 'view',
      event_name: 'collection_list',
      details_json: JSON.stringify({ query: 'sentinel' })
    }
  ];

  const buffer = await recordsToParquetBuffer(analyticsSchema, records);
  assert.ok(buffer);
  assert.ok(buffer.length > 0);
  assert.strictEqual(buffer.slice(0, 4).toString(), 'PAR1');
});

test('recordsToParquetBuffer successfully converts workflows records to valid parquet buffer', async () => {
  const records = [
    {
      timestamp: Date.now(),
      timestamp_iso: new Date().toISOString(),
      namespace: 'test-ns',
      name: 'cwl-workflow-xyz',
      user: 'testuser',
      phase: 'Succeeded',
      progress: '3/3',
      started_at: new Date().toISOString(),
      finished_at: new Date().toISOString(),
      duration_seconds: 120,
      cpu_duration_seconds: 60,
      memory_duration_bytes: 1048576,
      details_json: JSON.stringify({ template: 'cwl-runner' })
    }
  ];

  const buffer = await recordsToParquetBuffer(workflowsSchema, records);
  assert.ok(buffer);
  assert.ok(buffer.length > 0);
  assert.strictEqual(buffer.slice(0, 4).toString(), 'PAR1');
});

test('recordsToParquetBuffer successfully converts collections records to valid parquet buffer', async () => {
  const records = [
    {
      timestamp: Date.now(),
      timestamp_iso: new Date().toISOString(),
      namespace: 'test-ns',
      collection_id: 'sentinel-2-l2a',
      title: 'Sentinel-2 Level-2A',
      managed: true,
      in_external_catalog: true,
      item_count: 1500,
      items_added: 50,
      updates: 5,
      deletions: 0,
      total_managed_collections: 4,
      total_external_collections: 10,
      details_json: JSON.stringify({ themes: ['land'] })
    }
  ];

  const buffer = await recordsToParquetBuffer(collectionsSchema, records);
  assert.ok(buffer);
  assert.ok(buffer.length > 0);
  assert.strictEqual(buffer.slice(0, 4).toString(), 'PAR1');
});
