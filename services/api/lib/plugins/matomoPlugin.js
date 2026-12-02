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
 * Executes a secure HTTP POST API call to Matomo.
 */
async function callMatomoApi(targetUrl, method, idSite, dateParam, tokenAuth, extraParams = {}) {
  const queryParams = {
    module: 'API',
    method,
    idSite,
    period: 'day',
    date: dateParam,
    format: 'json',
    ...extraParams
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
    console.warn(`[MATOMO PLUGIN] Matomo API error for ${method}: ${response.data?.message}`);
    return null;
  }
  return response.data;
}

/**
 * Plugin to extract analytics and custom event metrics from Matomo.
 */
const matomoPlugin = {
  name: 'matomo',
  appTypes: ['matomo-spa'],

  /**
   * Extracts Matomo visits, pageviews, and custom events.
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

      // 1. VisitsSummary.get (visits, unique visitors, pageviews, bounce rate)
      try {
        const summaryData = await callMatomoApi(targetUrl, 'VisitsSummary.get', idSite, dateParam, tokenAuth);
        if (summaryData && typeof summaryData === 'object' && !Array.isArray(summaryData)) {
          const visits = parseInt(summaryData.nb_visits || '0', 10);
          const uniqVisitors = parseInt(summaryData.nb_uniq_visitors || summaryData.nb_users || '0', 10);
          const actions = parseInt(summaryData.nb_actions || summaryData.nb_pageviews || '0', 10);

          if (visits > 0 || actions > 0 || uniqVisitors > 0) {
            records.push({
              timestamp: targetMs,
              timestamp_iso: timestampIso,
              namespace: targetNamespace,
              app_type: 'matomo-spa',
              endpoint: '/summary',
              method: 'GET',
              status_code: 200,
              request_count: visits,
              event_category: 'visit_summary',
              event_action: 'summary',
              event_name: 'visits',
              details_json: JSON.stringify({
                nb_visits: visits,
                nb_uniq_visitors: uniqVisitors,
                nb_actions: actions,
                bounce_rate: String(summaryData.bounce_rate || '0%'),
                avg_time_on_site: parseInt(summaryData.avg_time_on_site || '0', 10)
              })
            });
          }
        }
      } catch (err) {
        const errMsg = extractMatomoErrorMessage(err.response?.data, err.message);
        console.warn(`[MATOMO PLUGIN] VisitsSummary.get failed: ${errMsg}`);
      }

      // 2. Actions.getPageUrls (top 10 pages/paths)
      try {
        const pagesData = await callMatomoApi(targetUrl, 'Actions.getPageUrls', idSite, dateParam, tokenAuth, { filter_limit: '10' });
        const pages = Array.isArray(pagesData) ? pagesData : [];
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
                nb_visits: parseInt(page.nb_visits || '0', 10),
                nb_hits: hits,
                avg_time_on_page: parseInt(page.avg_time_on_page || '0', 10)
              })
            });
          }
        }
      } catch (err) {
        const pageMsg = extractMatomoErrorMessage(err.response?.data, err.message);
        console.warn(`[MATOMO PLUGIN] Actions.getPageUrls failed: ${pageMsg}`);
      }

      // 3. Events.getCategory (top 10 custom event categories)
      try {
        const eventsData = await callMatomoApi(targetUrl, 'Events.getCategory', idSite, dateParam, tokenAuth, { filter_limit: '10' });
        const categories = Array.isArray(eventsData) ? eventsData : [];
        for (const cat of categories) {
          const eventCount = parseInt(cat.nb_events || '0', 10);
          if (eventCount > 0) {
            records.push({
              timestamp: targetMs,
              timestamp_iso: timestampIso,
              namespace: targetNamespace,
              app_type: 'matomo-spa',
              endpoint: `/events/${cat.label || 'event'}`,
              method: 'EVENT',
              status_code: 200,
              request_count: eventCount,
              event_category: 'custom_event',
              event_action: 'trigger',
              event_name: cat.label || 'event',
              details_json: JSON.stringify({
                nb_visits: parseInt(cat.nb_visits || '0', 10),
                nb_events: eventCount
              })
            });
          }
        }
      } catch (err) {
        const eventMsg = extractMatomoErrorMessage(err.response?.data, err.message);
        console.warn(`[MATOMO PLUGIN] Events.getCategory failed: ${eventMsg}`);
      }
    }

    // When Matomo is not configured or no events/pageviews exist, return []
    return records;
  }
};

module.exports = matomoPlugin;
