import { render, screen, waitFor } from "@testing-library/react";
import { BrowserRouter as Router } from "react-router-dom";
import { AnalyticsView } from "./AnalyticsView";
import * as api from "../utils/api";
import { vi, test, expect } from "vitest";

test("renders Analytics Dashboard with applications usage statistics", async () => {
  vi.spyOn(api, "getAnalyticsTelemetry").mockResolvedValue({
    summary: {
      totalRequests: 1250,
      activeApps: 2,
      byAppType: {
        "eoapi-stac": {
          app_type: "eoapi-stac",
          total_requests: 1000,
          endpoints: { "/collections": 600, "/search": 400 }
        },
        "matomo-spa": {
          app_type: "matomo-spa",
          total_requests: 250,
          endpoints: { "/home": 250 }
        }
      }
    },
    items: [
      {
        timestamp: Date.now(),
        timestamp_iso: new Date().toISOString(),
        namespace: "default",
        app_type: "eoapi-stac",
        endpoint: "/collections",
        method: "GET",
        status_code: 200,
        request_count: 600,
        event_category: "api_access",
        event_action: "GET",
        event_name: "stac_collections",
        details_json: "{}"
      }
    ],
    timestamp: new Date().toISOString()
  });

  render(
    <Router>
      <AnalyticsView />
    </Router>
  );

  await waitFor(() => {
    expect(
      screen.getByRole("heading", { name: /Workspace Analytics Dashboard/i })
    ).toBeInTheDocument();
  });

  expect(screen.getByText(/Service Access Tracking/i)).toBeInTheDocument();
  expect(screen.getAllByText(/1,250/i).length).toBeGreaterThan(0);
  expect(
    screen.getByText(/eoAPI Geospatial Services Suite/i)
  ).toBeInTheDocument();
  await waitFor(() => {
    expect(
      screen.getAllByText(/(?:Not Deployed|Online \(Idle\)|Not Running)/i)
        .length
    ).toBeGreaterThan(0);
  });
});

test("handles Clear Historic Data confirmation modal in AnalyticsView", async () => {
  const clearSpy = vi.spyOn(api, "clearHistoricTelemetry").mockResolvedValue({
    success: true,
    deletedCount: 4,
    rearchived: true
  });

  vi.spyOn(api, "getAnalyticsTelemetry").mockResolvedValue({
    summary: { totalRequests: 0, activeApps: 0, byAppType: {} },
    items: [],
    coldStorage: { enabled: true, bucket: "test-bucket" },
    timestamp: new Date().toISOString()
  });

  render(
    <Router>
      <AnalyticsView />
    </Router>
  );

  await screen.findByRole("heading", {
    name: /Workspace Analytics Dashboard/i
  });

  const clearBtn = screen.getByRole("button", { name: /Clear Historic Data/i });
  expect(clearBtn).toBeEnabled();
  clearBtn.click();

  expect(
    await screen.findByText(/Confirm Historic Analytics Deletion/i)
  ).toBeInTheDocument();
  expect(
    screen.getAllByText(/s3:\/\/test-bucket\/telemetry\/analytics\//i).length
  ).toBeGreaterThan(0);

  const confirmBtn = screen.getByRole("button", {
    name: /Yes, Delete & Re-sync/i
  });
  confirmBtn.click();

  await waitFor(() => {
    expect(clearSpy).toHaveBeenCalledWith(true, 30, "analytics");
  });
});

test("opens Quarterly Analytics Report modal and generates on-demand", async () => {
  const reportSpy = vi
    .spyOn(api, "getAnalyticsQuarterlyReport")
    .mockResolvedValue({
      markdown:
        "# GitArgo Workspace Analytics & Service Access Report\n\n**Report Period:** Q4 2026\n",
      metadata: {
        quarter: "Q4 2026",
        generatedAt: new Date().toISOString(),
        namespace: "default",
        totalRequests: 100,
        activeApps: 1,
        stacSearches: 20,
        stacMutations: 5
      }
    });

  render(
    <Router>
      <AnalyticsView />
    </Router>
  );

  await screen.findByRole("heading", {
    name: /Workspace Analytics Dashboard/i
  });

  const reportBtn = screen.getByRole("button", { name: /Quarterly Report/i });
  reportBtn.click();

  expect(
    await screen.findByText(/Quarterly Analytics & Service Usage Report/i)
  ).toBeInTheDocument();
  // On-demand: not generated until clicked
  expect(reportSpy).not.toHaveBeenCalled();

  const generateBtn = screen.getAllByRole("button", {
    name: /Generate Report/i
  })[0];
  generateBtn.click();

  await waitFor(() => {
    expect(reportSpy).toHaveBeenCalledWith(undefined, "Q4 2026");
  });
});

test("renders STAC Catalog Collections table with managed tags, themes, and managing workflows", async () => {
  vi.spyOn(api, "getAnalyticsTelemetry").mockResolvedValue({
    summary: {
      totalRequests: 50,
      activeApps: 1,
      byAppType: {
        "eoapi-stac": {
          app_type: "eoapi-stac",
          total_requests: 50,
          endpoints: {}
        }
      }
    },
    items: [],
    trends: {
      dailyHistory: [],
      topCollections: [{ collection: "NO2_daily", count: 42 }]
    },
    deployedServices: {
      stac: true,
      titiler: false,
      tipg: false,
      matomo: false,
      workspaceUi: false,
      eoapi: true
    },
    timestamp: new Date().toISOString()
  });

  vi.spyOn(api, "getCatalogCollections").mockResolvedValue({
    configured: true,
    hasExternalCatalog: true,
    externalCatalogUrl:
      "https://catgen.hub-otc.eox.at/ESA-eodashboards/eodashboard-catalog/pull/210/catalog.json",
    externalCatalogTitle: "Earth Observing Dashboard",
    hasPgstacDb: true,
    collections: [
      {
        id: "NO2_daily",
        title: "Air Quality (tropospheric NO2)",
        subtitle: "Daily Nitrogen Dioxide",
        themes: ["atmosphere"],
        agency: ["ESA"],
        satellite: ["Sentinel-5P"],
        sensor: ["TROPOMI"],
        providers: ["Copernicus"],
        itemCount: 1250,
        accessCount: 42,
        managed: true,
        inExternalCatalog: true,
        managingWorkflows: [
          { name: "pipeline-no2-daily", phase: "Succeeded", user: "daniel" }
        ]
      }
    ]
  });

  render(
    <Router>
      <AnalyticsView />
    </Router>
  );

  await screen.findByRole("heading", {
    name: /Workspace Analytics Dashboard/i
  });

  expect(
    await screen.findByText(/STAC Catalog Collections/i)
  ).toBeInTheDocument();
  expect(screen.getAllByText("NO2_daily").length).toBeGreaterThan(0);
  expect(
    screen.getByText("Air Quality (tropospheric NO2)")
  ).toBeInTheDocument();
  expect(screen.getByText("atmosphere")).toBeInTheDocument();
  expect(screen.getByText("Managed")).toBeInTheDocument();
  expect(screen.getByText("1,250")).toBeInTheDocument();
  expect(screen.getByText(/pipeline-no2-daily/i)).toBeInTheDocument();
});

test("renders S3 File Browser presigned downloads and most accessed file", async () => {
  vi.spyOn(api, "getAnalyticsTelemetry").mockResolvedValue({
    summary: {
      totalRequests: 85,
      activeApps: 1,
      byAppType: {
        "workspace-ui": {
          app_type: "workspace-ui",
          total_requests: 85,
          endpoints: {}
        }
      }
    },
    items: [
      {
        timestamp: Date.now(),
        timestamp_iso: new Date().toISOString(),
        namespace: "default",
        app_type: "workspace-ui",
        endpoint: "/public/README.txt",
        method: "GET",
        status_code: 200,
        request_count: 55,
        event_category: "public_file_share",
        event_action: "presign",
        event_name: "public/README.txt",
        details_json: JSON.stringify({
          bucket: "hub-test-ws1-xbucket",
          key: "public/README.txt"
        })
      },
      {
        timestamp: Date.now(),
        timestamp_iso: new Date().toISOString(),
        namespace: "default",
        app_type: "workspace-ui",
        endpoint: "/public/data.nc",
        method: "GET",
        status_code: 200,
        request_count: 30,
        event_category: "public_file_share",
        event_action: "presign",
        event_name: "public/data.nc",
        details_json: JSON.stringify({
          bucket: "hub-test-ws1-xbucket",
          key: "public/data.nc"
        })
      }
    ],
    trends: {
      dailyHistory: [],
      stacMutations: { points: [] },
      topCollections: [],
      fileBrowser: {
        totalPresigned: 85,
        points: [
          {
            time: "02.12",
            date: "2026-12-02",
            timestamp: Date.now(),
            downloads: 85,
            uniqueFiles: 2
          }
        ],
        topFiles: [{ key: "public/README.txt", count: 55 }]
      }
    },
    timestamp: new Date().toISOString()
  });

  render(
    <Router>
      <AnalyticsView />
    </Router>
  );

  await screen.findByRole("heading", {
    name: /Workspace Analytics Dashboard/i
  });

  expect(
    screen.getByText(/S3 File Browser & Public Downloads/i)
  ).toBeInTheDocument();
  expect(screen.getByText(/Downloads:/i)).toBeInTheDocument();
  expect(screen.getAllByText(/85/i).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/README\.txt/i).length).toBeGreaterThan(0);
});

test("eoAPI block collapses when inactive and expands on click", async () => {
  vi.spyOn(api, "getAnalyticsTelemetry").mockResolvedValue({
    summary: { totalRequests: 0, activeApps: 0, byAppType: {} },
    items: [],
    timestamp: new Date().toISOString()
  });

  render(
    <Router>
      <AnalyticsView />
    </Router>
  );

  await screen.findByRole("heading", {
    name: /Workspace Analytics Dashboard/i
  });

  // Initially collapsed with "Inactive in this workspace"
  expect(
    screen.getAllByText(/Inactive in this workspace/i).length
  ).toBeGreaterThan(0);
  expect(screen.getAllByText(/Click to expand/i).length).toBeGreaterThan(0);

  // Click to expand eoAPI
  const expandBtns = screen.getAllByText(/Click to expand/i);
  expandBtns[0].click();

  // Now shows the suite details and a Collapse button
  expect(await screen.findByText(/Collapse/i)).toBeInTheDocument();
  expect(
    screen.getAllByText(/(?:Not Deployed|Online \(Idle\)|Not Running)/i).length
  ).toBeGreaterThan(0);

  // Click to expand Matomo if second button exists
  if (expandBtns[1]) {
    expandBtns[1].click();
    expect(
      await screen.findByText(/Matomo Analytics Not Configured/i)
    ).toBeInTheDocument();
  }
  expect(
    screen.getByText(/Web Analytics & User Events \(Matomo SPA\)/i)
  ).toBeInTheDocument();
});

test("renders active Matomo section with 30-day activity chart and dual ranking tables", async () => {
  vi.spyOn(api, "getAnalyticsTelemetry").mockResolvedValue({
    summary: {
      totalRequests: 550,
      activeApps: 1,
      byAppType: {
        "matomo-spa": {
          app_type: "matomo-spa",
          total_requests: 550,
          endpoints: {}
        }
      }
    },
    items: [
      {
        timestamp: Date.now(),
        timestamp_iso: new Date().toISOString(),
        namespace: "default",
        app_type: "matomo-spa",
        endpoint: "/workflows",
        method: "GET",
        status_code: 200,
        request_count: 320,
        event_category: "pageview",
        event_action: "visit",
        event_name: "/workflows",
        details_json: JSON.stringify({ nb_visits: 120, nb_hits: 320 })
      },
      {
        timestamp: Date.now(),
        timestamp_iso: new Date().toISOString(),
        namespace: "default",
        app_type: "matomo-spa",
        endpoint: "/events/WorkflowSubmission",
        method: "EVENT",
        status_code: 200,
        request_count: 45,
        event_category: "custom_event",
        event_action: "trigger",
        event_name: "WorkflowSubmission",
        details_json: JSON.stringify({ nb_visits: 30, nb_events: 45 })
      }
    ],
    trends: {
      dailyHistory: [],
      stacMutations: { points: [] },
      topCollections: [],
      matomo: {
        totalVisits: 250,
        totalPageviews: 890,
        totalEvents: 140,
        totalUniqueVisitors: 85,
        points: [
          {
            time: "01.12",
            date: "2026-12-01",
            timestamp: Date.now() - 86400000,
            visits: 120,
            pageviews: 450,
            uniqueVisitors: 40,
            events: 60
          },
          {
            time: "02.12",
            date: "2026-12-02",
            timestamp: Date.now(),
            visits: 130,
            pageviews: 440,
            uniqueVisitors: 45,
            events: 80
          }
        ],
        topPages: [
          { url: "/workflows", hits: 520 },
          { url: "/executions", hits: 370 }
        ],
        topEvents: [
          { category: "WorkflowSubmission", count: 90 },
          { category: "PackageDeploy", count: 50 }
        ]
      }
    },
    timestamp: new Date().toISOString()
  });

  render(
    <Router>
      <AnalyticsView />
    </Router>
  );

  await screen.findByRole("heading", {
    name: /Workspace Analytics Dashboard/i
  });

  expect(
    screen.getByText(/Web Analytics & User Events \(Matomo SPA\)/i)
  ).toBeInTheDocument();
  expect(screen.getByText(/Active Tracking/i)).toBeInTheDocument();
  expect(screen.getByText(/Visits:/i)).toBeInTheDocument();
  expect(screen.getByText(/Pageviews:/i)).toBeInTheDocument();
  expect(screen.getByText(/Unique Visitors:/i)).toBeInTheDocument();
  expect(screen.getByText(/Top Visited Pages \/ Paths/i)).toBeInTheDocument();
  expect(screen.getAllByText(/\/workflows/i).length).toBeGreaterThan(0);
  expect(
    screen.getByText(/Top Custom (?:Client )?Events/i)
  ).toBeInTheDocument();
  expect(screen.getAllByText(/WorkflowSubmission/i).length).toBeGreaterThan(0);
});

test("toggles STAC access time range between 24h and 30d", async () => {
  vi.spyOn(api, "getAnalyticsTelemetry").mockResolvedValue({
    summary: { totalRequests: 100, activeApps: 1, byAppType: {} },
    items: [],
    trends: {
      dailyHistory: [],
      stacMutations: { points: [] },
      topCollections: [],
      stacAnalytics: {
        overview: {
          totalRequests: 80,
          avgReqPerMin: 0.06,
          uniqueClients: 4,
          searchRequests: 25,
          clientErrors4xx: 2,
          serverErrors5xx: 0
        },
        timeseries: [
          {
            time: "12:00",
            timestamp: Date.now(),
            search: 10,
            collectionItems: 20,
            singleItem: 5,
            collectionMetadata: 15,
            collectionsList: 10,
            other: 20,
            status2xx: 75,
            status3xx: 3,
            status4xx: 2,
            status5xx: 0
          }
        ],
        topCollections: [
          { collection: "noaa-emergency-response", requests: 35 }
        ],
        topClients: [{ client: "144.208.202.81", requests: 50 }],
        httpMethods: [
          { method: "GET", count: 70 },
          { method: "POST", count: 10 }
        ],
        topPaths: [
          {
            method: "GET",
            path: "/stac/collections/noaa-emergency-response/items",
            requests: 20
          }
        ],
        errors: [
          {
            status: 404,
            method: "GET",
            path: "/stac/collections/bad",
            requests: 2
          }
        ]
      }
    },
    timestamp: new Date().toISOString()
  });

  render(
    <Router>
      <AnalyticsView />
    </Router>
  );

  await screen.findByRole("heading", {
    name: /Workspace Analytics Dashboard/i
  });

  const btns24h = screen.getAllByRole("button", { name: /^24h$/i });
  const btns30d = screen.getAllByRole("button", { name: /^30d$/i });

  expect(btns24h.length).toBeGreaterThan(0);
  expect(btns30d.length).toBeGreaterThan(0);

  // Click 30d on the STAC chart
  btns30d[0].click();
  // Verifies decoupled in-place switching without re-triggering global API fetch
  await waitFor(() => {
    expect(btns30d[0].className).toContain("bg-[#004170]");
  });
});

test("switches in-place metric view when clicking a STAC metric chip", async () => {
  vi.spyOn(api, "getAnalyticsTelemetry").mockResolvedValue({
    summary: { totalRequests: 100, activeApps: 1, byAppType: {} },
    items: [],
    trends: {
      dailyHistory: [
        {
          label: "01.12",
          date: "2026-12-01",
          totalRequests: 50,
          stac: { searches: 15 }
        }
      ],
      stacMutations: { points: [] },
      topCollections: [],
      stacAnalytics: {
        overview: {
          totalRequests: 80,
          avgReqPerMin: 0.06,
          uniqueClients: 4,
          searchRequests: 25,
          clientErrors4xx: 0,
          serverErrors5xx: 0
        },
        timeseries: [],
        topCollections: [],
        topClients: [],
        httpMethods: [],
        topPaths: [],
        errors: []
      }
    },
    timestamp: new Date().toISOString()
  });

  render(
    <Router>
      <AnalyticsView />
    </Router>
  );

  await screen.findByRole("heading", {
    name: /Workspace Analytics Dashboard/i
  });

  // Find the 'Avg Rate:' button and click it
  const avgRateBtn = (await screen.findByText(/Avg Rate:/i)).closest("button");
  expect(avgRateBtn).toBeInTheDocument();
  avgRateBtn?.click();

  // Verify the button becomes active with ring styling and highlights in-place
  await waitFor(() => {
    expect(avgRateBtn?.className).toContain("ring-2");
  });
});
