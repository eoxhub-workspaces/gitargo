# Application Telemetry Plugins Guide

GitArgo's Analytics Dashboard and Resilient Parquet Archiver use a modular plugin architecture to track workspace and application usage (such as eoAPI STAC, TiTiler, TiPg, workspace-ui S3 File Browser, and Matomo SPAs).

This guide explains how to build, test, and register custom plugins for any application deployed within a workspace namespace.

---

## 1. Plugin Architecture Overview

The system collects:
1. **Hot Telemetry**: Real-time access and event metrics queried on-demand (e.g. from Prometheus PromQL, Loki log queries, or internal application endpoints).
2. **Cold Parquet Storage**: A scheduled background worker (`node-cron`) automatically writes extracted telemetry daily into Hive-partitioned Parquet files (`telemetry/analytics/year=YYYY/month=MM/day=DD/analytics.parquet`) on your configured S3 bucket.

Every plugin is an isolated Node.js module that exposes a standard interface.

---

## 2. Plugin Interface Specification

A plugin must export an object conforming to the following signature:

```javascript
module.exports = {
  // Unique identifier for the plugin
  name: 'my-service',

  // List of application types handled by this plugin (used for categorization and UI badges)
  appTypes: ['my-service-api', 'my-service-worker'],

  /**
   * Extracts metrics for the given workspace namespace and time range.
   *
   * @param {string} namespace - Target Kubernetes namespace (e.g. "default", "ws-user1").
   * @param {Object} options - Additional query parameters.
   * @param {number} [options.time] - Unix timestamp (seconds) for historical point-in-time extraction.
   * @param {Object} [options.coreV1Api] - Kubernetes CoreV1Api client (if pod queries are needed).
   * @param {Object} [options.customObjectsApi] - Kubernetes CustomObjectsApi client.
   * @returns {Promise<Array<AnalyticsRecord>>} - List of extracted records matching the Parquet schema.
   */
  async extractMetrics(namespace, options = {}) {
    // Extraction logic...
    return [
      {
        timestamp: Date.now(),
        timestamp_iso: new Date().toISOString(),
        namespace: namespace,
        app_type: 'my-service-api',
        endpoint: '/api/v1/resource',
        method: 'GET',
        status_code: 200,
        request_count: 142,
        event_category: 'api_access',
        event_action: 'GET',
        event_name: 'resource_fetch',
        details_json: JSON.stringify({ source: 'promql' })
      }
    ];
  }
};
```

### Analytics Record Schema

Each item in the returned array **must** conform to the following fields:

| Field | Type | Description | Example |
| :--- | :--- | :--- | :--- |
| `timestamp` | `number` (Int64) | Epoch timestamp in milliseconds. | `1796047960000` |
| `timestamp_iso` | `string` (UTF8) | ISO-8601 UTC timestamp string. | `"2026-11-30T12:00:00.000Z"` |
| `namespace` | `string` (UTF8) | Target workspace namespace. | `"hub-user1"` |
| `app_type` | `string` (UTF8) | Application identifier for badge and aggregation. | `"eoapi-stac"`, `"matomo-spa"` |
| `endpoint` | `string` (UTF8) | HTTP path or resource accessed. | `"/collections"`, `"/mosaicjson"` |
| `method` | `string` (UTF8) | HTTP method or event type. | `"GET"`, `"POST"`, `"EVENT"` |
| `status_code` | `number` (Int64) | HTTP response status code. | `200`, `404`, `500` |
| `request_count` | `number` (Int64) | Total number of requests/events in the period. | `450` |
| `event_category` | `string` (UTF8) | High-level event category. | `"api_access"`, `"spa_pageview"` |
| `event_action` | `string` (UTF8) | Specific action taken. | `"search"`, `"download"`, `"click"` |
| `event_name` | `string` (UTF8) | Human-readable event or route name. | `"collection_query"` |
| `details_json` | `string` (UTF8) | Stringified JSON object for metadata. | `"{\"query\":\"sentinel-2\"}"` |

---

## 3. Concrete Plugin Examples

### Example A: Prometheus PromQL Extractor (e.g. Traefik / Ingress)

Useful for extracting HTTP access metrics from Traefik ingress metrics or Kubernetes services:

```javascript
const { queryPrometheus, parsePrometheusValue } = require('../prometheusService');

const myServicePlugin = {
  name: 'my-service',
  appTypes: ['my-service'],

  async extractMetrics(namespace, options = {}) {
    const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
    const now = Date.now();
    const timestampIso = new Date(now).toISOString();
    const records = [];

    // Query request rate by status code from Traefik
    const query = `sum(increase(traefik_service_requests_total{service=~".*my-service.*", namespace="${targetNamespace}"}[1d])) by (code, method)`;
    const data = await queryPrometheus(query, options.time);

    if (data?.result?.length) {
      for (const r of data.result) {
        const method = r.metric?.method || 'GET';
        const code = parseInt(r.metric?.code || '200', 10);
        const count = Math.round(parsePrometheusValue({ result: [r] }));

        records.push({
          timestamp: now,
          timestamp_iso: timestampIso,
          namespace: targetNamespace,
          app_type: 'my-service',
          endpoint: '/api/v1',
          method,
          status_code: code,
          request_count: count,
          event_category: 'api_access',
          event_action: method,
          event_name: 'my_service_access',
          details_json: JSON.stringify(r.metric)
        });
      }
    }

    // Always provide a baseline record if no traffic was detected today
    if (records.length === 0) {
      records.push({
        timestamp: now,
        timestamp_iso: timestampIso,
        namespace: targetNamespace,
        app_type: 'my-service',
        endpoint: '/api/v1',
        method: 'GET',
        status_code: 200,
        request_count: 0,
        event_category: 'heartbeat',
        event_action: 'idle',
        event_name: 'service_idle',
        details_json: JSON.stringify({ status: 'healthy', baseline: true })
      });
    }

    return records;
  }
};

module.exports = myServicePlugin;
```

---

### Example B: External REST API Extractor (e.g. Matomo / Cloud Services)

Useful when extracting analytics from external reporting endpoints:

```javascript
const axios = require('axios');

const customAppPlugin = {
  name: 'custom-app',
  appTypes: ['custom-app'],

  async extractMetrics(namespace, options = {}) {
    const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
    const now = Date.now();
    const records = [];

    const apiKey = process.env.CUSTOM_APP_API_KEY;
    const apiUrl = process.env.CUSTOM_APP_URL;

    if (apiUrl && apiKey) {
      try {
        const res = await axios.get(`${apiUrl}/analytics/daily`, {
          headers: { Authorization: `Bearer ${apiKey}` },
          params: { namespace: targetNamespace },
          timeout: 4000
        });

        for (const item of res.data.events || []) {
          records.push({
            timestamp: now,
            timestamp_iso: new Date(now).toISOString(),
            namespace: targetNamespace,
            app_type: 'custom-app',
            endpoint: item.path || '/',
            method: 'EVENT',
            status_code: 200,
            request_count: item.count || 1,
            event_category: item.category || 'general',
            event_action: item.action || 'trigger',
            event_name: item.name || 'custom_event',
            details_json: JSON.stringify(item.details || {})
          });
        }
      } catch (err) {
        console.warn(`[CUSTOM_APP] Could not fetch analytics:`, err.message);
      }
    }

    return records;
  }
};

module.exports = customAppPlugin;
```

---

## 4. How to Register Your Plugin

There are two easy ways to register a new plugin:

### Option 1: Static Registration (Recommended)
Place your plugin in `services/api/lib/plugins/myPlugin.js` and add it to `services/api/lib/plugins/index.js`:

```javascript
const eoapiPlugin = require('./eoapiPlugin');
const matomoPlugin = require('./matomoPlugin');
const myPlugin = require('./myPlugin'); // <-- Add your plugin

const plugins = [
  eoapiPlugin,
  matomoPlugin,
  myPlugin // <-- Register here
];
```

### Option 2: Dynamic Runtime Registration
Call `registerPlugin()` at server initialization:

```javascript
const { registerPlugin } = require('./lib/plugins');
registerPlugin(myCustomPlugin);
```

---

## 5. Testing Your Plugin

To verify your plugin works without errors:

1. Add a test in `services/api/lib/extractors/extractors.test.js`:

```javascript
const myPlugin = require('../plugins/myPlugin');

test('myPlugin extracts valid records', async () => {
  const records = await myPlugin.extractMetrics('default');
  assert.ok(Array.isArray(records));
  assert.strictEqual(typeof records[0].request_count, 'number');
  assert.strictEqual(typeof records[0].app_type, 'string');
});
```

2. Run the test suite:
```bash
npm test --prefix services/api
```
