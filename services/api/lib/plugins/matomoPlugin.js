const axios = require("axios");

/**
 * Helper to extract plain-text error messages from Matomo JSON or HTML error pages.
 */
function extractMatomoErrorMessage(data, fallbackMsg) {
  if (!data) return fallbackMsg;
  if (typeof data === "object") {
    return data.message || JSON.stringify(data);
  }
  const str = String(data);
  const match =
    str.match(/<div[^>]*id=["']message["'][^>]*>([\s\S]*?)<\/div>/i) ||
    str.match(/<div[^>]*class=["']message["'][^>]*>([\s\S]*?)<\/div>/i) ||
    str.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  if (match && match[1]) {
    return match[1].replace(/<[^>]+>/g, "").trim();
  }
  return (
    str
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 300) || fallbackMsg
  );
}

/**
 * Executes a secure HTTP POST API call to Matomo.
 */
async function callMatomoApi(
  targetUrl,
  method,
  idSite,
  dateParam,
  tokenAuth,
  extraParams = {},
) {
  const segment =
    extraParams.segment !== undefined
      ? extraParams.segment
      : process.env.MATOMO_SEGMENT || null;

  const queryParams = {
    module: "API",
    method,
    idSite,
    period: "day",
    date: dateParam,
    format: "json",
    ...extraParams,
  };

  if (segment) {
    queryParams.segment = segment;
  }

  const postBody = new URLSearchParams({
    ...queryParams,
    token_auth: tokenAuth,
  });

  const response = await axios.post(targetUrl, postBody.toString(), {
    params: queryParams,
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    timeout: 5000,
  });

  if (response.data?.result === "error") {
    console.warn(
      `[MATOMO PLUGIN] Matomo API error for ${method}: ${response.data?.message}`,
    );
    return null;
  }
  return response.data;
}

/**
 * Plugin to extract analytics and custom event metrics from Matomo.
 */
const matomoPlugin = {
  name: "matomo",
  appTypes: ["matomo-spa"],

  /**
   * Extracts Matomo visits, pageviews, and custom events.
   */
  async extractMetrics(namespace, options = {}) {
    const targetNamespace =
      namespace || process.env.ARGO_NAMESPACE || "default";
    const targetMs = options.time
      ? options.time > 1e11
        ? options.time
        : options.time * 1000
      : Date.now();
    const timestampIso = new Date(targetMs).toISOString();
    const records = [];

    const matomoUrl = process.env.MATOMO_URL;
    const tokenAuth = process.env.MATOMO_TOKEN_AUTH;
    const idSite = process.env.MATOMO_SITE_ID || "1";
    const segment =
      options.segment !== undefined
        ? options.segment
        : process.env.MATOMO_SEGMENT || null;

    if (matomoUrl && tokenAuth) {
      // Ensure target URL points to index.php
      const targetUrl = matomoUrl.includes(".php")
        ? matomoUrl
        : `${matomoUrl.replace(/\/$/, "")}/index.php`;
      const dateParam = options.time
        ? new Date(targetMs).toISOString().slice(0, 10)
        : "today";
      const segmentParam = segment ? { segment } : {};

      // 1. VisitsSummary.get (visits, unique visitors, pageviews, bounce rate)
      try {
        const summaryData = await callMatomoApi(
          targetUrl,
          "VisitsSummary.get",
          idSite,
          dateParam,
          tokenAuth,
          segmentParam,
        );
        if (
          summaryData &&
          typeof summaryData === "object" &&
          !Array.isArray(summaryData)
        ) {
          const visits = parseInt(summaryData.nb_visits || "0", 10);
          const uniqVisitors = parseInt(
            summaryData.nb_uniq_visitors || summaryData.nb_users || "0",
            10,
          );
          const actions = parseInt(
            summaryData.nb_actions || summaryData.nb_pageviews || "0",
            10,
          );

          if (visits > 0 || actions > 0 || uniqVisitors > 0) {
            records.push({
              timestamp: targetMs,
              timestamp_iso: timestampIso,
              namespace: targetNamespace,
              app_type: "matomo-spa",
              endpoint: "/summary",
              method: "GET",
              status_code: 200,
              request_count: visits,
              event_category: "visit_summary",
              event_action: "summary",
              event_name: "visits",
              details_json: JSON.stringify({
                nb_visits: visits,
                nb_uniq_visitors: uniqVisitors,
                nb_actions: actions,
                bounce_rate: String(summaryData.bounce_rate || "0%"),
                avg_time_on_site: parseInt(
                  summaryData.avg_time_on_site || "0",
                  10,
                ),
                ...(segment ? { segment } : {}),
              }),
            });
          }
        }
      } catch (err) {
        const errMsg = extractMatomoErrorMessage(
          err.response?.data,
          err.message,
        );
        console.warn(`[MATOMO PLUGIN] VisitsSummary.get failed: ${errMsg}`);
      }

      // 2. Actions.getPageUrls (top 10 pages/paths)
      try {
        const pagesData = await callMatomoApi(
          targetUrl,
          "Actions.getPageUrls",
          idSite,
          dateParam,
          tokenAuth,
          { filter_limit: "10", ...segmentParam },
        );
        const pages = Array.isArray(pagesData) ? pagesData : [];
        for (const page of pages) {
          const hits = parseInt(page.nb_hits || page.nb_visits || "0", 10);
          if (hits > 0) {
            const urlLabel = page.label || page.url || "/";
            records.push({
              timestamp: targetMs,
              timestamp_iso: timestampIso,
              namespace: targetNamespace,
              app_type: "matomo-spa",
              endpoint: urlLabel.startsWith("/") ? urlLabel : `/${urlLabel}`,
              method: "GET",
              status_code: 200,
              request_count: hits,
              event_category: "pageview",
              event_action: "visit",
              event_name: urlLabel,
              details_json: JSON.stringify({
                nb_visits: parseInt(page.nb_visits || "0", 10),
                nb_hits: hits,
                avg_time_on_page: parseInt(page.avg_time_on_page || "0", 10),
                ...(segment ? { segment } : {}),
              }),
            });
          }
        }
      } catch (err) {
        const pageMsg = extractMatomoErrorMessage(
          err.response?.data,
          err.message,
        );
        console.warn(`[MATOMO PLUGIN] Actions.getPageUrls failed: ${pageMsg}`);
      }

      // 3. Events.getCategory (top 10 custom event categories)
      try {
        const eventsData = await callMatomoApi(
          targetUrl,
          "Events.getCategory",
          idSite,
          dateParam,
          tokenAuth,
          { filter_limit: "10", ...segmentParam },
        );
        const categories = Array.isArray(eventsData) ? eventsData : [];
        for (const cat of categories) {
          const eventCount = parseInt(cat.nb_events || "0", 10);
          if (eventCount > 0) {
            records.push({
              timestamp: targetMs,
              timestamp_iso: timestampIso,
              namespace: targetNamespace,
              app_type: "matomo-spa",
              endpoint: `/events/${cat.label || "event"}`,
              method: "EVENT",
              status_code: 200,
              request_count: eventCount,
              event_category: "custom_event",
              event_action: "trigger",
              event_name: cat.label || "event",
              details_json: JSON.stringify({
                nb_visits: parseInt(cat.nb_visits || "0", 10),
                nb_events: eventCount,
                ...(segment ? { segment } : {}),
              }),
            });
          }
        }
      } catch (err) {
        const eventMsg = extractMatomoErrorMessage(
          err.response?.data,
          err.message,
        );
        console.warn(`[MATOMO PLUGIN] Events.getCategory failed: ${eventMsg}`);
      }

      // 4. VisitTime.getVisitInformationPerServerTime (hourly distribution for 24h view)
      try {
        const hourlyData = await callMatomoApi(
          targetUrl,
          "VisitTime.getVisitInformationPerServerTime",
          idSite,
          dateParam,
          tokenAuth,
          segmentParam,
        );
        const hourlyItems = Array.isArray(hourlyData)
          ? hourlyData
          : hourlyData && typeof hourlyData === "object"
            ? Object.values(hourlyData)
            : [];

        const hourlyBuckets = [];
        for (const item of hourlyItems) {
          const match = String(item.label || "").match(/(\d+)/);
          const h = match ? parseInt(match[1], 10) : -1;
          if (h >= 0 && h < 24) {
            hourlyBuckets.push({
              hour: h,
              time: `${String(h).padStart(2, "0")}:00`,
              visits: parseInt(item.nb_visits || "0", 10),
              pageviews: parseInt(
                item.nb_actions || item.nb_pageviews || "0",
                10,
              ),
              uniqueVisitors: parseInt(
                item.nb_uniq_visitors || item.nb_users || "0",
                10,
              ),
              events: 0,
            });
          }
        }

        if (hourlyBuckets.length > 0) {
          hourlyBuckets.sort((a, b) => a.hour - b.hour);
          records.push({
            timestamp: targetMs,
            timestamp_iso: timestampIso,
            namespace: targetNamespace,
            app_type: "matomo-spa",
            endpoint: "/hourly",
            method: "GET",
            status_code: 200,
            request_count: hourlyBuckets.reduce((sum, b) => sum + b.visits, 0),
            event_category: "hourly_summary",
            event_action: "summary",
            event_name: "hourly",
            details_json: JSON.stringify({
              hourly: hourlyBuckets,
              ...(segment ? { segment } : {}),
            }),
          });
        }
      } catch (err) {
        const hMsg = extractMatomoErrorMessage(err.response?.data, err.message);
        console.warn(
          `[MATOMO PLUGIN] VisitTime.getVisitInformationPerServerTime failed: ${hMsg}`,
        );
      }
    }

    // When Matomo is not configured or no events/pageviews exist, return []
    return records;
  },

  /**
   * Fetches 24-hour distribution from Matomo for the current day.
   */
  async getHourlyMetrics(options = {}) {
    const matomoUrl = process.env.MATOMO_URL;
    const tokenAuth = process.env.MATOMO_TOKEN_AUTH;
    const idSite = process.env.MATOMO_SITE_ID || "1";
    const segment =
      options.segment !== undefined
        ? options.segment
        : process.env.MATOMO_SEGMENT || null;

    const defaultHours = Array.from({ length: 24 }, (_, i) => ({
      hour: i,
      time: `${String(i).padStart(2, "0")}:00`,
      visits: 0,
      pageviews: 0,
      uniqueVisitors: 0,
      events: 0,
    }));

    if (!matomoUrl || !tokenAuth) {
      return defaultHours;
    }

    try {
      const targetUrl = matomoUrl.includes(".php")
        ? matomoUrl
        : `${matomoUrl.replace(/\/$/, "")}/index.php`;
      const dateParam = options.time
        ? new Date(options.time).toISOString().slice(0, 10)
        : "today";
      const segmentParam = segment ? { segment } : {};

      const hourlyData = await callMatomoApi(
        targetUrl,
        "VisitTime.getVisitInformationPerServerTime",
        idSite,
        dateParam,
        tokenAuth,
        segmentParam,
      );

      const items = Array.isArray(hourlyData)
        ? hourlyData
        : hourlyData && typeof hourlyData === "object"
          ? Object.values(hourlyData)
          : [];

      for (const item of items) {
        const match = String(item.label || "").match(/(\d+)/);
        const h = match ? parseInt(match[1], 10) : -1;
        if (h >= 0 && h < 24) {
          defaultHours[h].visits = parseInt(item.nb_visits || "0", 10);
          defaultHours[h].pageviews = parseInt(
            item.nb_actions || item.nb_pageviews || "0",
            10,
          );
          defaultHours[h].uniqueVisitors = parseInt(
            item.nb_uniq_visitors || item.nb_users || "0",
            10,
          );
        }
      }
    } catch {
      // fallback
    }

    return defaultHours;
  },
};

module.exports = matomoPlugin;
