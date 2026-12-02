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
  expect(screen.getByText(/eoAPI Geospatial Services Suite/i)).toBeInTheDocument();
  expect(screen.getAllByText(/Service Not Running or Idle/i).length).toBeGreaterThan(0);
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

  await screen.findByRole("heading", { name: /Workspace Analytics Dashboard/i });

  const clearBtn = screen.getByRole("button", { name: /Clear Historic Data/i });
  expect(clearBtn).toBeEnabled();
  clearBtn.click();

  expect(await screen.findByText(/Confirm Historic Analytics Deletion/i)).toBeInTheDocument();
  expect(screen.getAllByText(/s3:\/\/test-bucket\/telemetry\/analytics\//i).length).toBeGreaterThan(0);

  const confirmBtn = screen.getByRole("button", { name: /Yes, Delete & Re-sync/i });
  confirmBtn.click();

  await waitFor(() => {
    expect(clearSpy).toHaveBeenCalledWith(true, 30, "analytics");
  });
});

test("opens Quarterly Analytics Report modal and generates on-demand", async () => {
  const reportSpy = vi.spyOn(api, "getAnalyticsQuarterlyReport").mockResolvedValue({
    markdown: "# GitArgo Workspace Analytics & Service Access Report\n\n**Report Period:** Q4 2026\n",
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

  await screen.findByRole("heading", { name: /Workspace Analytics Dashboard/i });

  const reportBtn = screen.getByRole("button", { name: /Quarterly Report/i });
  reportBtn.click();

  expect(await screen.findByText(/Quarterly Analytics & Service Usage Report/i)).toBeInTheDocument();
  // On-demand: not generated until clicked
  expect(reportSpy).not.toHaveBeenCalled();

  const generateBtn = screen.getAllByRole("button", { name: /Generate Report/i })[0];
  generateBtn.click();

  await waitFor(() => {
    expect(reportSpy).toHaveBeenCalledWith(undefined, "Q4 2026");
  });
});

test("opens STAC 30-Day Evolution modal when clicking Collection Mutations card", async () => {
  vi.spyOn(api, "getAnalyticsTelemetry").mockResolvedValue({
    summary: {
      totalRequests: 50,
      activeApps: 1,
      byAppType: { "eoapi-stac": { app_type: "eoapi-stac", total_requests: 50, endpoints: {} } }
    },
    items: [
      {
        timestamp: Date.now(),
        timestamp_iso: new Date().toISOString(),
        namespace: "default",
        app_type: "eoapi-stac",
        endpoint: "/collections/sentinel-2",
        method: "POST",
        status_code: 200,
        request_count: 5,
        event_category: "collection_access",
        event_action: "POST",
        event_name: "sentinel-2",
        details_json: "{}"
      }
    ],
    trends: {
      dailyHistory: [],
      stacMutations: {
        points: [
          { time: "01.12", timestamp: Date.now(), searches: 10, creates: 5, updates: 2, deletes: 0, totalMutations: 7 }
        ]
      },
      topCollections: [{ collection: "sentinel-2", count: 5 }]
    },
    timestamp: new Date().toISOString()
  });

  render(
    <Router>
      <AnalyticsView />
    </Router>
  );

  await screen.findByRole("heading", { name: /Workspace Analytics Dashboard/i });

  // Click on Collection Mutations card
  const mutationsCard = screen.getByText(/30-Day Trend & Evolution/i);
  mutationsCard.click();

  expect(await screen.findByText(/STAC Catalog Mutations & Searches \(30-Day Evolution\)/i)).toBeInTheDocument();
  expect(screen.getByText(/Daily Operations Timeline/i)).toBeInTheDocument();
});

test("renders S3 File Browser presigned downloads and most accessed file", async () => {
  vi.spyOn(api, "getAnalyticsTelemetry").mockResolvedValue({
    summary: {
      totalRequests: 85,
      activeApps: 1,
      byAppType: { "workspace-ui": { app_type: "workspace-ui", total_requests: 85, endpoints: {} } }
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
        details_json: JSON.stringify({ bucket: "hub-test-ws1-xbucket", key: "public/README.txt" })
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
        details_json: JSON.stringify({ bucket: "hub-test-ws1-xbucket", key: "public/data.nc" })
      }
    ],
    trends: {
      dailyHistory: [],
      stacMutations: { points: [] },
      topCollections: [],
      fileBrowser: {
        totalPresigned: 85,
        points: [{ time: "02.12", date: "2026-12-02", timestamp: Date.now(), downloads: 85, uniqueFiles: 2 }],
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

  await screen.findByRole("heading", { name: /Workspace Analytics Dashboard/i });

  expect(screen.getByText(/S3 File Browser & Public Downloads/i)).toBeInTheDocument();
  expect(screen.getByText(/Total Presigned Downloads/i)).toBeInTheDocument();
  expect(screen.getAllByText(/85/i).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/README\.txt/i).length).toBeGreaterThan(0);
  expect(screen.getByText(/Daily Presigned Downloads \(Last 30 Days\)/i)).toBeInTheDocument();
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

  await screen.findByRole("heading", { name: /Workspace Analytics Dashboard/i });

  // Initially collapsed with "Inactive in this workspace"
  expect(screen.getAllByText(/Inactive in this workspace/i).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/Click to expand/i).length).toBeGreaterThan(0);

  // Click to expand eoAPI
  const expandBtns = screen.getAllByText(/Click to expand/i);
  expandBtns[0].click();

  // Now shows the suite details and a Collapse button
  expect(await screen.findByText(/Collapse/i)).toBeInTheDocument();
  expect(screen.getAllByText(/Service Not Running or Idle/i).length).toBeGreaterThan(0);

  // Click to expand Matomo if second button exists
  if (expandBtns[1]) {
    expandBtns[1].click();
    expect(await screen.findByText(/Matomo Analytics Not Configured/i)).toBeInTheDocument();
  }
  expect(screen.getByText(/Web Analytics & User Events \(Matomo SPA\)/i)).toBeInTheDocument();
});

test("renders active Matomo section with 30-day activity chart and dual ranking tables", async () => {
  vi.spyOn(api, "getAnalyticsTelemetry").mockResolvedValue({
    summary: { totalRequests: 550, activeApps: 1, byAppType: { "matomo-spa": { total_requests: 550, endpoints: {} } } },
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
          { time: "01.12", date: "2026-12-01", timestamp: Date.now() - 86400000, visits: 120, pageviews: 450, uniqueVisitors: 40, events: 60 },
          { time: "02.12", date: "2026-12-02", timestamp: Date.now(), visits: 130, pageviews: 440, uniqueVisitors: 45, events: 80 }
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

  await screen.findByRole("heading", { name: /Workspace Analytics Dashboard/i });

  expect(screen.getByText(/Web Analytics & User Events \(Matomo SPA\)/i)).toBeInTheDocument();
  expect(screen.getByText(/Active Tracking/i)).toBeInTheDocument();
  expect(screen.getByText(/Visits \(Sessions\)/i)).toBeInTheDocument();
  expect(screen.getByText(/Total Pageviews/i)).toBeInTheDocument();
  expect(screen.getByText(/Unique Visitors/i)).toBeInTheDocument();
  expect(screen.getByText(/Top Visited Pages \/ Paths/i)).toBeInTheDocument();
  expect(screen.getAllByText(/\/workflows/i).length).toBeGreaterThan(0);
  expect(screen.getByText(/Top Custom Client Events/i)).toBeInTheDocument();
  expect(screen.getAllByText(/WorkflowSubmission/i).length).toBeGreaterThan(0);
});
