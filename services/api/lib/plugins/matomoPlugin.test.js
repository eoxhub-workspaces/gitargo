const test = require("node:test");
const assert = require("node:assert");
const axios = require("axios");
const matomoPlugin = require("./matomoPlugin");

test("matomoPlugin includes segment parameter when MATOMO_SEGMENT is configured", async () => {
  const origUrl = process.env.MATOMO_URL;
  const origToken = process.env.MATOMO_TOKEN_AUTH;
  const origSite = process.env.MATOMO_SITE_ID;
  const origSegment = process.env.MATOMO_SEGMENT;

  process.env.MATOMO_URL = "https://matomo.example.com";
  process.env.MATOMO_TOKEN_AUTH = "dummy_token";
  process.env.MATOMO_SITE_ID = "3";
  process.env.MATOMO_SEGMENT = "pageUrl=@workspace.hub-test-ws1";

  let capturedRequests = [];
  const originalPost = axios.post;
  axios.post = async (url, data, config) => {
    capturedRequests.push({ url, data, config });
    if (config?.params?.method === "VisitsSummary.get") {
      return {
        data: {
          nb_visits: 120,
          nb_uniq_visitors: 45,
          nb_actions: 310,
        },
      };
    }
    return { data: [] };
  };

  try {
    const records = await matomoPlugin.extractMetrics("default", {});
    assert.ok(Array.isArray(records));
    assert.ok(records.length > 0);

    // Verify all outbound requests included the segment parameter
    assert.ok(capturedRequests.length > 0);
    for (const req of capturedRequests) {
      assert.strictEqual(
        req.config.params.segment,
        "pageUrl=@workspace.hub-test-ws1",
      );
      assert.ok(
        req.data.includes("segment=pageUrl%40workspace.hub-test-ws1") ||
          req.data.includes("segment=pageUrl"),
      );
    }

    // Verify details_json includes segment
    const summaryRec = records.find((r) => r.endpoint === "/summary");
    assert.ok(summaryRec);
    const parsed = JSON.parse(summaryRec.details_json);
    assert.strictEqual(parsed.segment, "pageUrl=@workspace.hub-test-ws1");
  } finally {
    axios.post = originalPost;
    if (origUrl) process.env.MATOMO_URL = origUrl;
    else delete process.env.MATOMO_URL;
    if (origToken) process.env.MATOMO_TOKEN_AUTH = origToken;
    else delete process.env.MATOMO_TOKEN_AUTH;
    if (origSite) process.env.MATOMO_SITE_ID = origSite;
    else delete process.env.MATOMO_SITE_ID;
    if (origSegment) process.env.MATOMO_SEGMENT = origSegment;
    else delete process.env.MATOMO_SEGMENT;
  }
});

test("matomoPlugin does not include segment parameter when MATOMO_SEGMENT is unset", async () => {
  const origUrl = process.env.MATOMO_URL;
  const origToken = process.env.MATOMO_TOKEN_AUTH;
  const origSegment = process.env.MATOMO_SEGMENT;

  process.env.MATOMO_URL = "https://matomo.example.com";
  process.env.MATOMO_TOKEN_AUTH = "dummy_token";
  delete process.env.MATOMO_SEGMENT;

  let capturedParams = [];
  const originalPost = axios.post;
  axios.post = async (url, data, config) => {
    capturedParams.push(config?.params);
    return { data: {} };
  };

  try {
    await matomoPlugin.extractMetrics("default", {});
    assert.ok(capturedParams.length > 0);
    for (const params of capturedParams) {
      assert.strictEqual(params.segment, undefined);
    }
  } finally {
    axios.post = originalPost;
    if (origUrl) process.env.MATOMO_URL = origUrl;
    else delete process.env.MATOMO_URL;
    if (origToken) process.env.MATOMO_TOKEN_AUTH = origToken;
    else delete process.env.MATOMO_TOKEN_AUTH;
    if (origSegment) process.env.MATOMO_SEGMENT = origSegment;
    else delete process.env.MATOMO_SEGMENT;
  }
});

test("matomoPlugin getHourlyMetrics returns 24 hours parsed from Matomo VisitTime API", async () => {
  const origUrl = process.env.MATOMO_URL;
  const origToken = process.env.MATOMO_TOKEN_AUTH;

  process.env.MATOMO_URL = "https://matomo.example.com";
  process.env.MATOMO_TOKEN_AUTH = "dummy_token";

  const originalPost = axios.post;
  axios.post = async (url, data, config) => {
    if (
      config?.params?.method === "VisitTime.getVisitInformationPerServerTime"
    ) {
      return {
        data: [
          { label: "0h", nb_visits: 5, nb_actions: 12, nb_users: 3 },
          { label: "14h", nb_visits: 25, nb_actions: 80, nb_users: 18 },
        ],
      };
    }
    return { data: [] };
  };

  try {
    const hours = await matomoPlugin.getHourlyMetrics();
    assert.strictEqual(hours.length, 24);
    assert.strictEqual(hours[0].time, "00:00");
    assert.strictEqual(hours[0].visits, 5);
    assert.strictEqual(hours[0].pageviews, 12);
    assert.strictEqual(hours[14].time, "14:00");
    assert.strictEqual(hours[14].visits, 25);
    assert.strictEqual(hours[14].pageviews, 80);
    assert.strictEqual(hours[1].visits, 0);
  } finally {
    axios.post = originalPost;
    if (origUrl) process.env.MATOMO_URL = origUrl;
    else delete process.env.MATOMO_URL;
    if (origToken) process.env.MATOMO_TOKEN_AUTH = origToken;
    else delete process.env.MATOMO_TOKEN_AUTH;
  }
});
