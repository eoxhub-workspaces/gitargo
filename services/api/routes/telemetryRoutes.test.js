const test = require("node:test");
const assert = require("node:assert");
const express = require("express");
const { createTelemetryRouter } = require("./telemetryRoutes");

const defaultTestCtx = {
  skipAuth: true,
  enableOperations: true,
  enableAnalytics: true,
};

test("GET /operations returns aggregated summary and items", async () => {
  const router = createTelemetryRouter(defaultTestCtx);
  const app = express();
  app.use(express.json());
  app.use("/telemetry", router);

  const server = app.listen(0);
  const port = server.address().port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/telemetry/operations`);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(data.summary);
    assert.ok(Array.isArray(data.items));
    assert.strictEqual(typeof data.summary.totalPods, "number");
    assert.strictEqual(typeof data.summary.runningPods, "number");
    assert.strictEqual(typeof data.summary.vulnerabilities, "object");
  } finally {
    server.close();
  }
});

test("GET /analytics returns aggregated summary and app groupings", async () => {
  const router = createTelemetryRouter(defaultTestCtx);
  const app = express();
  app.use(express.json());
  app.use("/telemetry", router);

  const server = app.listen(0);
  const port = server.address().port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/telemetry/analytics`);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(data.summary);
    assert.ok(Array.isArray(data.items));
    assert.strictEqual(typeof data.summary.totalRequests, "number");
    assert.ok(data.summary.byAppType);
  } finally {
    server.close();
  }
});

test("GET /analytics/collections returns collections response", async () => {
  const router = createTelemetryRouter(defaultTestCtx);
  const app = express();
  app.use(express.json());
  app.use("/telemetry", router);

  const server = app.listen(0);
  const port = server.address().port;

  try {
    const res = await fetch(
      `http://127.0.0.1:${port}/telemetry/analytics/collections`,
    );
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(typeof data.configured, "boolean");
    assert.ok(Array.isArray(data.collections));
  } finally {
    server.close();
  }
});

test("GET /operations/report returns quarterly markdown and metadata", async () => {
  const router = createTelemetryRouter(defaultTestCtx);
  const app = express();
  app.use(express.json());
  app.use("/telemetry", router);

  const server = app.listen(0);
  const port = server.address().port;

  try {
    // 1. Test JSON format
    const res = await fetch(
      `http://127.0.0.1:${port}/telemetry/operations/report?quarter=Q4-2026`,
    );
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(data.markdown);
    assert.ok(data.metadata);
    assert.strictEqual(data.metadata.quarter, "Q4-2026");
    assert.ok(
      data.markdown.includes("Workspace Operations & Reliability Report"),
    );

    // 2. Test Markdown raw download format
    const mdRes = await fetch(
      `http://127.0.0.1:${port}/telemetry/operations/report?format=markdown&download=true`,
    );
    assert.strictEqual(mdRes.status, 200);
    assert.ok(mdRes.headers.get("content-type").includes("text/markdown"));
    const mdText = await mdRes.text();
    assert.ok(mdText.includes("# Workspace Operations & Reliability Report"));

    // 2b. Test HTML download format
    const htmlRes = await fetch(
      `http://127.0.0.1:${port}/telemetry/operations/report?format=html&download=true`,
    );
    assert.strictEqual(htmlRes.status, 200);
    assert.ok(htmlRes.headers.get("content-type").includes("text/html"));
    const htmlText = await htmlRes.text();
    assert.ok(htmlText.includes("Workspace Operations & Reliability Report"));
  } finally {
    server.close();
  }
});

test("GET /analytics/report returns analytics quarterly markdown report", async () => {
  const router = createTelemetryRouter(defaultTestCtx);
  const app = express();
  app.use(express.json());
  app.use("/telemetry", router);

  const server = app.listen(0);
  const port = server.address().port;

  try {
    const res = await fetch(
      `http://127.0.0.1:${port}/telemetry/analytics/report?quarter=Q4-2026`,
    );
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(data.markdown);
    assert.ok(data.metadata);
    assert.strictEqual(data.metadata.quarter, "Q4-2026");
    assert.ok(
      data.markdown.includes("Workspace Analytics & Service Access Report"),
    );
  } finally {
    server.close();
  }
});

test("POST /cold-storage/clear handles unconfigured bucket gracefully", async () => {
  const router = createTelemetryRouter(defaultTestCtx);
  const app = express();
  app.use(express.json());
  app.use("/telemetry", router);

  const server = app.listen(0);
  const port = server.address().port;

  try {
    const res = await fetch(
      `http://127.0.0.1:${port}/telemetry/cold-storage/clear`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rearchive: false }),
      },
    );
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    // When no S3 bucket is configured in test env, returns coldStorageConfigured: false
    assert.strictEqual(data.coldStorageConfigured, false);
  } finally {
    server.close();
  }
});

test("Feature flags: GET /operations and /analytics return 404 NotEnabled when flags are false", async () => {
  const router = createTelemetryRouter({
    enableOperations: false,
    enableAnalytics: false,
  });
  const app = express();
  app.use(express.json());
  app.use("/telemetry", router);

  const server = app.listen(0);
  const port = server.address().port;

  try {
    const resOps = await fetch(`http://127.0.0.1:${port}/telemetry/operations`);
    assert.strictEqual(resOps.status, 404);
    const dataOps = await resOps.json();
    assert.strictEqual(dataOps.error, "NotEnabled");

    const resAna = await fetch(`http://127.0.0.1:${port}/telemetry/analytics`);
    assert.strictEqual(resAna.status, 404);
    const dataAna = await resAna.json();
    assert.strictEqual(dataAna.error, "NotEnabled");
  } finally {
    server.close();
  }
});

test("Subgroup RBAC: rejects requests without required subgroup (e.g. developer) and allows authorized (e.g. admin)", async () => {
  const router = createTelemetryRouter({
    enableOperations: true,
    enableAnalytics: true,
  });
  const app = express();
  app.use(express.json());
  app.use("/telemetry", router);

  const server = app.listen(0);
  const port = server.address().port;

  try {
    // 1. Request with developer subgroup should be rejected with 403 Forbidden
    const devRes = await fetch(
      `http://127.0.0.1:${port}/telemetry/operations`,
      {
        headers: {
          "x-auth-request-groups": "/hub-test-ws1/developer",
        },
      },
    );
    assert.strictEqual(devRes.status, 403);
    const devData = await devRes.json();
    assert.strictEqual(devData.error, "Forbidden");
    assert.ok(devData.message.includes("membership in subgroup"));

    // 2. Request with admin subgroup should be accepted with 200 OK
    const adminRes = await fetch(
      `http://127.0.0.1:${port}/telemetry/operations`,
      {
        headers: {
          "x-auth-request-groups": "/hub-test-ws1/admin",
        },
      },
    );
    assert.strictEqual(adminRes.status, 200);
  } finally {
    server.close();
  }
});
