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

  expect(screen.getByText(/Hot Telemetry Active/i)).toBeInTheDocument();
  expect(screen.getByText(/1,250/i)).toBeInTheDocument();
  expect(screen.getByText(/\/collections/i)).toBeInTheDocument();
});
