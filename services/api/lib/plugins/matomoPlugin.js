const axios = require('axios');

/**
 * Plugin to extract analytics and custom event metrics from Matomo.
 */
const matomoPlugin = {
  name: 'matomo',
  appTypes: ['matomo-spa'],

  /**
   * Extracts Matomo events and access statistics.
   */
  async extractMetrics(namespace, options = {}) {
    const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
    const now = Date.now();
    const timestampIso = new Date(now).toISOString();
    const records = [];

    const matomoUrl = process.env.MATOMO_URL;
    const tokenAuth = process.env.MATOMO_TOKEN_AUTH;
    const idSite = process.env.MATOMO_SITE_ID || '1';

    if (matomoUrl && tokenAuth) {
      try {
        const response = await axios.get(matomoUrl, {
          params: {
            module: 'API',
            method: 'Events.getCategory',
            idSite: idSite,
            period: 'day',
            date: 'today',
            format: 'JSON',
            token_auth: tokenAuth
          },
          timeout: 4000
        });

        const categories = Array.isArray(response.data) ? response.data : [];
        for (const cat of categories) {
          records.push({
            timestamp: now,
            timestamp_iso: timestampIso,
            namespace: targetNamespace,
            app_type: 'matomo-spa',
            endpoint: '/events',
            method: 'EVENT',
            status_code: 200,
            request_count: parseInt(cat.nb_events || '0', 10),
            event_category: cat.label || 'general',
            event_action: 'trigger',
            event_name: cat.label || 'event',
            details_json: JSON.stringify({
              nb_visits: cat.nb_visits || 0,
              nb_events: cat.nb_events || 0
            })
          });
        }
      } catch (err) {
        console.warn(`[MATOMO PLUGIN] Failed to fetch events from Matomo:`, err.message);
      }
    }

    // Baseline record if no external Matomo records were fetched
    if (records.length === 0) {
      records.push({
        timestamp: now,
        timestamp_iso: timestampIso,
        namespace: targetNamespace,
        app_type: 'matomo-spa',
        endpoint: '/app',
        method: 'GET',
        status_code: 200,
        request_count: 0,
        event_category: 'spa_visit',
        event_action: 'pageview',
        event_name: 'home',
        details_json: JSON.stringify({ source: 'matomo-plugin', status: 'idle' })
      });
    }

    return records;
  }
};

module.exports = matomoPlugin;
