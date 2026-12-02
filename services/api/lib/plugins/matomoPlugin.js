const axios = require('axios');

/**
 * Helper to extract plain-text error messages from Matomo JSON or HTML error pages.
 */
function extractMatomoErrorMessage(data, fallbackMsg) {
  if (!data) return fallbackMsg;
  if (typeof data === 'object') {
    return data.message || JSON.stringify(data);
  }
  const str = String(data);
  const match = str.match(/<div[^>]*id=["']message["'][^>]*>([\s\S]*?)<\/div>/i) ||
                str.match(/<div[^>]*class=["']message["'][^>]*>([\s\S]*?)<\/div>/i) ||
                str.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  if (match && match[1]) {
    return match[1].replace(/<[^>]+>/g, '').trim();
  }
  return str.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300) || fallbackMsg;
}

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
    const targetMs = options.time ? (options.time > 1e11 ? options.time : options.time * 1000) : Date.now();
    const timestampIso = new Date(targetMs).toISOString();
    const records = [];

    const matomoUrl = process.env.MATOMO_URL;
    const tokenAuth = process.env.MATOMO_TOKEN_AUTH;
    const idSite = process.env.MATOMO_SITE_ID || '1';

    if (matomoUrl && tokenAuth) {
      // Ensure target URL points to index.php
      const targetUrl = matomoUrl.includes('.php') ? matomoUrl : `${matomoUrl.replace(/\/$/, '')}/index.php`;
      const dateParam = options.time ? new Date(targetMs).toISOString().slice(0, 10) : 'today';

      // 1. Try Events.getCategory (custom client events)
      try {
        const queryParams = {
          module: 'API',
          method: 'Events.getCategory',
          idSite: idSite,
          period: 'day',
          date: dateParam,
          format: 'json'
        };

        const postBody = new URLSearchParams({
          ...queryParams,
          token_auth: tokenAuth
        });

        const response = await axios.post(targetUrl, postBody.toString(), {
          params: queryParams, // Send module=API and format=json in query string as well
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          timeout: 5000
        });

        if (response.data?.result === 'error') {
          console.warn(`[MATOMO PLUGIN] Matomo API error for Events.getCategory: ${response.data?.message}`);
        }

        const categories = Array.isArray(response.data) ? response.data : [];
        for (const cat of categories) {
          const eventCount = parseInt(cat.nb_events || '0', 10);
          if (eventCount > 0) {
            records.push({
              timestamp: targetMs,
              timestamp_iso: timestampIso,
              namespace: targetNamespace,
              app_type: 'matomo-spa',
              endpoint: '/events',
              method: 'EVENT',
              status_code: 200,
              request_count: eventCount,
              event_category: cat.label || 'general',
              event_action: 'trigger',
              event_name: cat.label || 'event',
              details_json: JSON.stringify({
                nb_visits: cat.nb_visits || 0,
                nb_events: eventCount
              })
            });
          }
        }
      } catch (err) {
        const errMsg = extractMatomoErrorMessage(err.response?.data, err.message);
        console.warn(`[MATOMO PLUGIN] Events.getCategory failed: ${errMsg}`);
      }

      // 2. If no custom events were extracted, fallback to Actions.getPageUrls (pageviews tracking)
      if (records.length === 0) {
        try {
          const queryParams = {
            module: 'API',
            method: 'Actions.getPageUrls',
            idSite: idSite,
            period: 'day',
            date: dateParam,
            format: 'json'
          };

          const postBody = new URLSearchParams({
            ...queryParams,
            token_auth: tokenAuth
          });

          const response = await axios.post(targetUrl, postBody.toString(), {
            params: queryParams,
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded'
            },
            timeout: 5000
          });

          if (response.data?.result === 'error') {
            console.warn(`[MATOMO PLUGIN] Matomo API error for Actions.getPageUrls: ${response.data?.message}`);
          }

          const pages = Array.isArray(response.data) ? response.data : [];
          for (const page of pages) {
            const hits = parseInt(page.nb_hits || page.nb_visits || '0', 10);
            if (hits > 0) {
              const urlLabel = page.label || page.url || '/';
              records.push({
                timestamp: targetMs,
                timestamp_iso: timestampIso,
                namespace: targetNamespace,
                app_type: 'matomo-spa',
                endpoint: urlLabel.startsWith('/') ? urlLabel : `/${urlLabel}`,
                method: 'GET',
                status_code: 200,
                request_count: hits,
                event_category: 'pageview',
                event_action: 'visit',
                event_name: urlLabel,
                details_json: JSON.stringify({
                  nb_visits: page.nb_visits || 0,
                  nb_hits: hits,
                  avg_time_on_page: page.avg_time_on_page || 0
                })
              });
            }
          }
        } catch (pageErr) {
          const pageMsg = extractMatomoErrorMessage(pageErr.response?.data, pageErr.message);
          console.warn(`[MATOMO PLUGIN] Actions.getPageUrls failed: ${pageMsg}`);
        }
      }
    }

    // When Matomo is not configured or no events/pageviews exist, return []
    return records;
  }
};

module.exports = matomoPlugin;
