const { queryPrometheus, parsePrometheusValue } = require('../prometheusService');

/**
 * Plugin to extract metrics for eoAPI services (STAC API, TiTiler, TiPg).
 */
const eoapiPlugin = {
  name: 'eoapi',
  appTypes: ['eoapi-stac', 'eoapi-titiler', 'eoapi-tipg'],

  /**
   * Extracts eoAPI metrics from Prometheus or application endpoints.
   */
  async extractMetrics(namespace, options = {}) {
    const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
    const now = Date.now();
    const timestampIso = new Date(now).toISOString();
    const records = [];

    // PromQL queries for ingress/service requests matching eoapi, stac, titiler, and tipg
    const services = [
      { type: 'eoapi-stac', pattern: '.*stac.*' },
      { type: 'eoapi-titiler', pattern: '.*titiler.*' },
      { type: 'eoapi-tipg', pattern: '.*tipg.*' }
    ];

    for (const s of services) {
      // 1. Total request count by status code
      const query = `sum(increase(traefik_service_requests_total{service=~"${s.pattern}", namespace="${targetNamespace}"}[1d])) by (code, method)`;
      const data = await queryPrometheus(query);

      let foundMetrics = false;
      if (data && data.result && data.result.length > 0) {
        for (const r of data.result) {
          const method = r.metric?.method || 'GET';
          const code = parseInt(r.metric?.code || '200', 10);
          const count = Math.round(parsePrometheusValue({ result: [r] }));

          if (count > 0) {
            foundMetrics = true;
            records.push({
              timestamp: now,
              timestamp_iso: timestampIso,
              namespace: targetNamespace,
              app_type: s.type,
              endpoint: s.type === 'eoapi-stac' ? '/collections' : (s.type === 'eoapi-titiler' ? '/cog/tiles' : '/items'),
              method: method,
              status_code: code,
              request_count: count,
              event_category: 'api_access',
              event_action: method,
              event_name: `${s.type}_request`,
              details_json: JSON.stringify({ pattern: s.pattern, metric: r.metric })
            });
          }
        }
      }

      // If no live traffic was recorded yet today, output a baseline heartbeat record
      if (!foundMetrics) {
        records.push({
          timestamp: now,
          timestamp_iso: timestampIso,
          namespace: targetNamespace,
          app_type: s.type,
          endpoint: s.type === 'eoapi-stac' ? '/collections' : (s.type === 'eoapi-titiler' ? '/cog/tiles' : '/items'),
          method: 'GET',
          status_code: 200,
          request_count: 0,
          event_category: 'heartbeat',
          event_action: 'ping',
          event_name: `${s.type}_idle`,
          details_json: JSON.stringify({ status: 'healthy', baseline: true })
        });
      }
    }

    return records;
  }
};

module.exports = eoapiPlugin;
