const test = require('node:test');
const assert = require('node:assert');
const { extractOperationsMetrics } = require('./operationsExtractor');
const { extractAnalyticsMetrics } = require('./analyticsExtractor');
const { registerPlugin } = require('../plugins');

test('extractOperationsMetrics returns valid schema records without crashing', async () => {
  const records = await extractOperationsMetrics('default', {});
  assert.ok(Array.isArray(records));
  assert.ok(records.length > 0);
  const r = records[0];
  assert.strictEqual(typeof r.timestamp, 'number');
  assert.strictEqual(typeof r.namespace, 'string');
  assert.strictEqual(typeof r.uptime_seconds, 'number');
  assert.strictEqual(typeof r.error_count, 'number');
  assert.strictEqual(typeof r.cpu_usage_cores, 'number');
  assert.strictEqual(typeof r.memory_usage_bytes, 'number');
});

test('extractAnalyticsMetrics extracts metrics from plugins including eoapi and matomo', async () => {
  const records = await extractAnalyticsMetrics('default', {});
  assert.ok(Array.isArray(records));
  assert.ok(records.length > 0);
  const types = records.map(r => r.app_type);
  assert.ok(types.includes('eoapi-stac'));
  assert.ok(types.includes('eoapi-titiler'));
  assert.ok(types.includes('eoapi-tipg'));
  assert.ok(types.includes('matomo-spa'));
});

test('registerPlugin allows dynamically registering new application plugins', async () => {
  const customPlugin = {
    name: 'custom-service',
    appTypes: ['custom-app'],
    async extractMetrics(ns) {
      return [{
        timestamp: Date.now(),
        timestamp_iso: new Date().toISOString(),
        namespace: ns,
        app_type: 'custom-app',
        endpoint: '/api/v1/health',
        method: 'GET',
        status_code: 200,
        request_count: 10,
        event_category: 'custom',
        event_action: 'ping',
        event_name: 'health_check',
        details_json: '{}'
      }];
    }
  };

  registerPlugin(customPlugin);
  const records = await extractAnalyticsMetrics('default', {});
  const customRecords = records.filter(r => r.app_type === 'custom-app');
  assert.strictEqual(customRecords.length, 1);
  assert.strictEqual(customRecords[0].request_count, 10);
});
