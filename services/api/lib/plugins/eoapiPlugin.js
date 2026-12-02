const { queryPrometheus, parsePrometheusValue } = require('../prometheusService');
const { queryLokiRange } = require('../lokiService');

/**
 * Plugin to extract granular analytics metrics for eoAPI services:
 * - STAC API (eoapi-stac): collection access, updates (PUT/PATCH), creates (POST), deletes (DELETE), searches
 * - TiTiler (eoapi-titiler): raster layer access, tile rendering
 * - TiPg (eoapi-tipg): vector collection access, OGC features
 */
const eoapiPlugin = {
  name: 'eoapi',
  appTypes: ['eoapi-stac', 'eoapi-titiler', 'eoapi-tipg'],

  /**
   * Extracts eoAPI metrics from Loki access logs and Prometheus Traefik router metrics.
   */
  async extractMetrics(namespace, options = {}) {
    const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
    const targetMs = options.time ? options.time * 1000 : Date.now();
    const timestampIso = new Date(targetMs).toISOString();
    const records = [];

    const ONE_DAY_MS = 24 * 3600 * 1000;
    const endMs = targetMs;
    const startMs = targetMs - ONE_DAY_MS;

    // 1. STAC API (eoapi-stac) Granular Tracking via Loki
    try {
      // 1.1 Collection access & CRUD operations (GET/POST/PUT/PATCH/DELETE /collections/{collection})
      const stacCollectionQuery = `sum by (collection, method) (count_over_time({namespace="${targetNamespace}", pod=~".*(stac|eoapi).*"} | regexp "(?P<method>GET|POST|PUT|PATCH|DELETE) /collections/(?P<collection>[a-zA-Z0-9_-]+)" [1d]))`;
      const stacCollData = await queryLokiRange(stacCollectionQuery, startMs, endMs, '1d', 4000);
      if (stacCollData?.result && Array.isArray(stacCollData.result)) {
        for (const stream of stacCollData.result) {
          const collection = stream.metric?.collection;
          const method = stream.metric?.method || 'GET';
          if (!collection || collection === 'unknown') continue;

          let count = 0;
          if (Array.isArray(stream.values)) {
            for (const [, valStr] of stream.values) {
              count += parseInt(valStr, 10) || 0;
            }
          }

          if (count > 0) {
            records.push({
              timestamp: targetMs,
              timestamp_iso: timestampIso,
              namespace: targetNamespace,
              app_type: 'eoapi-stac',
              endpoint: `/collections/${collection}`,
              method: method,
              status_code: 200,
              request_count: count,
              event_category: 'collection_access',
              event_action: method,
              event_name: collection,
              details_json: JSON.stringify({
                collection,
                operation: method === 'POST' ? 'create' : method === 'DELETE' ? 'delete' : method === 'GET' ? 'read' : 'update'
              })
            });
          }
        }
      }

      // 1.2 STAC Searches (/search)
      const stacSearchQuery = `sum by (method) (count_over_time({namespace="${targetNamespace}", pod=~".*(stac|eoapi).*"} |~ "(?i)/search" [1d]))`;
      const stacSearchData = await queryLokiRange(stacSearchQuery, startMs, endMs, '1d', 4000);
      if (stacSearchData?.result && Array.isArray(stacSearchData.result)) {
        for (const stream of stacSearchData.result) {
          const method = stream.metric?.method || 'POST';
          let count = 0;
          if (Array.isArray(stream.values)) {
            for (const [, valStr] of stream.values) {
              count += parseInt(valStr, 10) || 0;
            }
          }
          if (count > 0) {
            records.push({
              timestamp: targetMs,
              timestamp_iso: timestampIso,
              namespace: targetNamespace,
              app_type: 'eoapi-stac',
              endpoint: '/search',
              method: method,
              status_code: 200,
              request_count: count,
              event_category: 'search',
              event_action: 'search_query',
              event_name: 'stac_search',
              details_json: JSON.stringify({ type: 'catalog_search', method })
            });
          }
        }
      }
    } catch (err) {
      console.warn('[ANALYTICS] Could not query STAC logs from Loki:', err.message);
    }

    // 2. TiTiler (eoapi-titiler) Raster Tile & Layer Usage
    try {
      const titilerQuery = `sum by (layer) (count_over_time({namespace="${targetNamespace}", pod=~".*titiler.*"} | regexp "/(cog|tiles)/[^/]+/(?P<layer>[a-zA-Z0-9_-]+)" [1d]))`;
      const titilerData = await queryLokiRange(titilerQuery, startMs, endMs, '1d', 4000);
      if (titilerData?.result && Array.isArray(titilerData.result)) {
        for (const stream of titilerData.result) {
          const layer = stream.metric?.layer;
          if (!layer || layer === 'unknown') continue;
          let count = 0;
          if (Array.isArray(stream.values)) {
            for (const [, valStr] of stream.values) {
              count += parseInt(valStr, 10) || 0;
            }
          }
          if (count > 0) {
            records.push({
              timestamp: targetMs,
              timestamp_iso: timestampIso,
              namespace: targetNamespace,
              app_type: 'eoapi-titiler',
              endpoint: `/tiles/${layer}`,
              method: 'GET',
              status_code: 200,
              request_count: count,
              event_category: 'raster_tile',
              event_action: 'render',
              event_name: layer,
              details_json: JSON.stringify({ layer, type: 'raster' })
            });
          }
        }
      }
    } catch (err) {
      console.warn('[ANALYTICS] Could not query TiTiler logs from Loki:', err.message);
    }

    // 3. TiPg (eoapi-tipg) Vector Layer Usage
    try {
      const tipgQuery = `sum by (collection) (count_over_time({namespace="${targetNamespace}", pod=~".*tipg.*"} | regexp "/collections/(?P<collection>[a-zA-Z0-9_-]+)" [1d]))`;
      const tipgData = await queryLokiRange(tipgQuery, startMs, endMs, '1d', 4000);
      if (tipgData?.result && Array.isArray(tipgData.result)) {
        for (const stream of tipgData.result) {
          const collection = stream.metric?.collection;
          if (!collection || collection === 'unknown') continue;
          let count = 0;
          if (Array.isArray(stream.values)) {
            for (const [, valStr] of stream.values) {
              count += parseInt(valStr, 10) || 0;
            }
          }
          if (count > 0) {
            records.push({
              timestamp: targetMs,
              timestamp_iso: timestampIso,
              namespace: targetNamespace,
              app_type: 'eoapi-tipg',
              endpoint: `/collections/${collection}`,
              method: 'GET',
              status_code: 200,
              request_count: count,
              event_category: 'vector_features',
              event_action: 'query',
              event_name: collection,
              details_json: JSON.stringify({ collection, type: 'vector' })
            });
          }
        }
      }
    } catch (err) {
      console.warn('[ANALYTICS] Could not query TiPg logs from Loki:', err.message);
    }

    // 4. Prometheus Traefik router requests (overall ingress traffic)
    const services = [
      { type: 'eoapi-stac', pattern: '.*stac.*' },
      { type: 'eoapi-titiler', pattern: '.*(titiler|raster).*' },
      { type: 'eoapi-tipg', pattern: '.*(tipg|vector).*' }
    ];

    for (const s of services) {
      try {
        // Enforce targetNamespace in router name to prevent capturing traffic from other namespaces
        const query = `sum(increase(traefik_router_requests_total{router=~".*${targetNamespace}.*${s.pattern}.*"}[1d])) by (code, method)`;
        const data = await queryPrometheus(query, Math.floor(endMs / 1000));
        if (data?.result && Array.isArray(data.result)) {
          for (const r of data.result) {
            const method = r.metric?.method || 'GET';
            const code = parseInt(r.metric?.code || '200', 10);
            const count = Math.round(parsePrometheusValue({ result: [r] }));
            if (count > 0) {
              records.push({
                timestamp: targetMs,
                timestamp_iso: timestampIso,
                namespace: targetNamespace,
                app_type: s.type,
                endpoint: s.type === 'eoapi-stac' ? '/api/stac' : (s.type === 'eoapi-titiler' ? '/api/raster' : '/api/vector'),
                method: method,
                status_code: code,
                request_count: count,
                event_category: 'ingress_traffic',
                event_action: method,
                event_name: `${s.type}_traffic`,
                details_json: JSON.stringify({ pattern: s.pattern, metric: r.metric })
              });
            }
          }
        }
      } catch (err) {
        // Prometheus query optional
      }
    }

    // No fake heartbeat status_code: 200 is pushed if services are inactive or have zero traffic.
    return records;
  }
};

module.exports = eoapiPlugin;
