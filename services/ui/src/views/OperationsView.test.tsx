import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { BrowserRouter as Router } from "react-router-dom";
import { OperationsView } from "./OperationsView";
import * as api from "../utils/api";
import { vi, test, expect } from "vitest";

test("renders Operations Dashboard with summary and opens modals on card click", async () => {
  vi.spyOn(api, "getOperationsTelemetry").mockResolvedValue({
    summary: {
      totalPods: 2,
      runningPods: 2,
      totalRestarts: 0,
      totalErrors: 0,
      vulnerabilities: { critical: 0, high: 0, medium: 1, low: 2 },
      cpuUsageCores: 0.5,
      memoryUsageBytes: 104857600
    },
    items: [
      {
        timestamp: Date.now(),
        timestamp_iso: new Date().toISOString(),
        namespace: "default",
        pod: "eoapi-stac-pod",
        container: "stac",
        status: "Running",
        uptime_seconds: 3600,
        restart_count: 0,
        error_count: 0,
        is_failing: false,
        is_crashloop: false,
        cpu_usage_cores: 0.25,
        memory_usage_bytes: 52428800,
        vulnerabilities_critical: 0,
        vulnerabilities_high: 0,
        vulnerabilities_medium: 1,
        vulnerabilities_low: 2
      }
    ],
    certificates: [
      {
        name: "test-cert",
        subject: "CN=test.domain.com",
        issuer: "Let's Encrypt",
        validTo: new Date(Date.now() + 45 * 86400000).toISOString(),
        daysRemaining: 45,
        isExpiringSoon: false,
        isExpired: false
      }
    ],
    trends: {
      hourlyLogErrors: {
        points: [{ time: "12:00", timestamp: Date.now(), "eoapi-stac-pod": 0 }],
        pods: ["eoapi-stac-pod"]
      },
      dailyHistory: []
    },
    timestamp: new Date().toISOString()
  });

  render(
    <Router>
      <OperationsView />
    </Router>
  );

  await waitFor(() => {
    expect(
      screen.getByRole("heading", { name: /Operations Dashboard/i })
    ).toBeInTheDocument();
  });

  expect(screen.getByText(/Live Workspace Telemetry/i)).toBeInTheDocument();
  expect(screen.getByText(/All Systems Nominal/i)).toBeInTheDocument();

  // Click on Workload Health card to open the Pods modal
  fireEvent.click(screen.getByText(/Inspect pods status/i));
  expect(
    await screen.findByText(/Workload Fleet Inventory & Health/i)
  ).toBeInTheDocument();
  expect(screen.getByText(/eoapi-stac-pod/i)).toBeInTheDocument();

  // Close modal and click on Crash Sentinel card
  fireEvent.click(screen.getByRole("button", { name: "" })); // close button
  fireEvent.click(screen.getByText(/View crash diagnostics & restarts/i));
  expect(
    await screen.findByText(/Crash Sentinel & Incident Diagnostics/i)
  ).toBeInTheDocument();

  // Close modal and click on TLS Certificates card
  fireEvent.click(screen.getByRole("button", { name: "" })); // close button
  fireEvent.click(screen.getByText(/View certificates/i));
  expect(
    await screen.findByText(/Ingress SSL\/TLS Certificates Health/i)
  ).toBeInTheDocument();
  expect(screen.getByText(/test-cert/i)).toBeInTheDocument();
});

test("handles Clear Historic Data confirmation modal and triggers deletion", async () => {
  const clearSpy = vi.spyOn(api, "clearHistoricTelemetry").mockResolvedValue({
    success: true,
    deletedCount: 5,
    rearchived: true
  });

  vi.spyOn(api, "getOperationsTelemetry").mockResolvedValue({
    summary: {
      totalPods: 1,
      runningPods: 1,
      totalRestarts: 0,
      totalErrors: 0,
      vulnerabilities: { critical: 0, high: 0, medium: 0, low: 0 },
      cpuUsageCores: 0.1,
      memoryUsageBytes: 104857600
    },
    items: [],
    coldStorage: {
      enabled: true,
      bucket: "test-telemetry-bucket"
    },
    timestamp: new Date().toISOString()
  });

  render(
    <Router>
      <OperationsView />
    </Router>
  );

  await screen.findByRole("heading", { name: /Operations Dashboard/i });

  const clearBtn = screen.getByRole("button", { name: /Clear Historic Data/i });
  expect(clearBtn).toBeEnabled();

  // Click clear button to open warning modal
  fireEvent.click(clearBtn);

  expect(
    await screen.findByText(/Confirm Historic Telemetry Deletion/i)
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      /Are you sure you want to delete historical telemetry on S3\?/i
    )
  ).toBeInTheDocument();
  expect(
    screen.getByText(/s3:\/\/test-telemetry-bucket\/telemetry\//i)
  ).toBeInTheDocument();

  // Click confirm button
  const confirmBtn = screen.getByRole("button", {
    name: /Yes, Delete & Re-sync/i
  });
  fireEvent.click(confirmBtn);

  await waitFor(() => {
    expect(clearSpy).toHaveBeenCalledWith(true, 30, "all");
  });
});

test("opens Quarterly Report modal and displays generated markdown preview", async () => {
  const reportSpy = vi
    .spyOn(api, "getOperationsQuarterlyReport")
    .mockResolvedValue({
      markdown:
        "# GitArgo Workspace Operations & Reliability Report\n\n**Report Period:** Q4 2026\n\n## 1. Executive Summary\n",
      metadata: {
        quarter: "Q4 2026",
        generatedAt: new Date().toISOString(),
        namespace: "default",
        healthStatus: "Nominal",
        availabilityPercent: "100.0",
        totalPods: 1,
        failingPodsCount: 0,
        expiringCertsCount: 0,
        criticalVulnsCount: 0
      }
    });

  render(
    <Router>
      <OperationsView />
    </Router>
  );

  await screen.findByRole("heading", { name: /Operations Dashboard/i });

  const reportBtn = screen.getByRole("button", { name: /Quarterly Report/i });
  fireEvent.click(reportBtn);

  expect(
    await screen.findByText(/Quarterly Operations & Reliability Report/i)
  ).toBeInTheDocument();
  // On-demand: reportSpy should NOT have been called yet until Generate is clicked
  expect(reportSpy).not.toHaveBeenCalled();

  // Click Generate Report button inside the modal
  const generateBtn = screen.getAllByRole("button", {
    name: /Generate Report/i
  })[0];
  fireEvent.click(generateBtn);

  await waitFor(() => {
    expect(reportSpy).toHaveBeenCalledWith(undefined, "Q4 2026");
  });

  // Verify preview content
  expect(await screen.findByText(/Executive Summary/i)).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Copy to Clipboard/i })
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Download \.md/i })
  ).toBeInTheDocument();
});

test("toggles error log range between 24h and 30d", async () => {
  vi.spyOn(api, "getOperationsTelemetry").mockResolvedValue({
    summary: {
      totalPods: 1,
      runningPods: 1,
      totalRestarts: 0,
      totalErrors: 0,
      vulnerabilities: { critical: 0, high: 0, medium: 0, low: 0 },
      cpuUsageCores: 0.1,
      memoryUsageBytes: 104857600
    },
    items: [],
    timestamp: new Date().toISOString()
  });

  render(
    <Router>
      <OperationsView />
    </Router>
  );

  await screen.findByRole("heading", { name: /Operations Dashboard/i });

  const past30Btns = screen.getAllByRole("button", { name: /^30d$/i });
  expect(past30Btns.length).toBeGreaterThan(0);
  fireEvent.click(past30Btns[0]);

  await waitFor(() => {
    expect(past30Btns[0].className).toContain("bg-[#004170]");
  });
});

test("renders JupyterLab user sessions section with active worker pods", async () => {
  vi.spyOn(api, "getOperationsTelemetry").mockResolvedValue({
    summary: {
      totalPods: 1,
      runningPods: 1,
      totalRestarts: 0,
      totalErrors: 0,
      vulnerabilities: { critical: 0, high: 0, medium: 0, low: 0 },
      cpuUsageCores: 0.45,
      memoryUsageBytes: 2147483648
    },
    items: [
      {
        timestamp: Date.now(),
        timestamp_iso: new Date().toISOString(),
        namespace: "hub-test-ws1",
        pod: "jupyter-daniel-worker",
        container: "notebook",
        status: "Running",
        uptime_seconds: 7200,
        restart_count: 0,
        error_count: 0,
        cpu_usage_cores: 0.45,
        memory_usage_bytes: 2147483648,
        vulnerabilities_critical: 0,
        vulnerabilities_high: 0,
        vulnerabilities_medium: 0,
        vulnerabilities_low: 0,
        image_version: "registry.eox.at/esa/vlab-notebook:v1.2",
        is_ready: true,
        jupyter_user: "daniel",
        cpu_request: "1.5",
        cpu_limit: "3",
        memory_request: "10.8G",
        memory_limit: "12G",
        gpu_limit: "1"
      }
    ],
    timestamp: new Date().toISOString()
  });

  render(
    <Router>
      <OperationsView />
    </Router>
  );

  await screen.findByRole("heading", { name: /Operations Dashboard/i });

  expect(
    screen.getByText(/JupyterLab User Sessions \(JupyterHub\)/i)
  ).toBeInTheDocument();
  expect(screen.getByText(/1 Active Session/i)).toBeInTheDocument();
  expect(screen.getByText("daniel")).toBeInTheDocument();
  expect(screen.getByText(/jupyter-daniel-worker/i)).toBeInTheDocument();
  expect(screen.getByText(/vlab-notebook:v1.2/i)).toBeInTheDocument();
  expect(screen.getAllByText(/1 GPU/i).length).toBeGreaterThan(0);
});

test("renders JupyterLab 30-Day historical trend chart with CPU and RAM toggles", async () => {
  vi.spyOn(api, "getOperationsTelemetry").mockResolvedValue({
    summary: {
      totalPods: 1,
      runningPods: 1,
      totalRestarts: 0,
      totalErrors: 0,
      vulnerabilities: { critical: 0, high: 0, medium: 0, low: 0 },
      cpuUsageCores: 0.45,
      memoryUsageBytes: 2147483648
    },
    items: [],
    trends: {
      dailyHistory: [],
      jupyterSessions: {
        points: [
          {
            time: "02.12",
            date: "2026-12-02",
            timestamp: 1733184000000,
            sessions: 2,
            cpuLimit: 6,
            memLimitGb: 24,
            cpuUsage: 1.25,
            memUsageGb: 5.5,
            gpus: 1,
            usersCount: 2
          }
        ]
      }
    },
    timestamp: new Date().toISOString()
  });

  render(
    <Router>
      <OperationsView />
    </Router>
  );

  await screen.findByRole("heading", { name: /Operations Dashboard/i });

  expect(screen.getByText(/JupyterLab User Sessions/i)).toBeInTheDocument();
  const cpuBtn = screen.getByRole("button", { name: /CPU.*:/i });
  const ramBtn = screen.getByRole("button", { name: /RAM.*:/i });
  const sessBtn = screen.getByRole("button", { name: /Sessions:/i });

  expect(cpuBtn).toBeInTheDocument();
  expect(ramBtn).toBeInTheDocument();
  expect(sessBtn).toBeInTheDocument();

  fireEvent.click(cpuBtn);
  await waitFor(() => {
    expect(cpuBtn.className).toContain("ring-2");
  });
});
