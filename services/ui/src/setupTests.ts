// jest-dom adds custom jest matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import "@testing-library/jest-dom";
import { vi } from "vitest";

// Polyfill ResizeObserver for recharts ResponsiveContainer in jsdom
(globalThis as any).ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Globally mock API calls to avoid ECONNREFUSED network errors in jsdom during component testing
vi.mock("./utils/api", async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    getConfig: vi.fn().mockResolvedValue({
      enableWorkflows: true,
      enableOgcPackages: true,
      enableApplications: true,
      enableOperations: true,
      enableAnalytics: true,
      version: "0.6.2"
    }),
    getPackages: vi.fn().mockResolvedValue([]),
    getExecutions: vi.fn().mockResolvedValue([]),
    getWorkflows: vi.fn().mockResolvedValue([]),
    getPublishedWorkflows: vi.fn().mockResolvedValue([]),
    getApplications: vi.fn().mockResolvedValue([]),
    getOperationsTelemetry: vi.fn().mockResolvedValue({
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
    }),
    getAnalyticsTelemetry: vi.fn().mockResolvedValue({
      summary: {
        totalRequests: 0,
        activeApps: 0,
        byAppType: {}
      },
      items: [],
      timestamp: new Date().toISOString()
    }),
    clearHistoricTelemetry: vi.fn().mockResolvedValue({
      success: true,
      deletedCount: 2,
      rearchived: true
    }),
    getOperationsQuarterlyReport: vi.fn().mockResolvedValue({
      markdown:
        "# GitArgo Workspace Operations & Reliability Report\n\n**Report Period:** Q4 2026\n",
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
    }),
    getAnalyticsQuarterlyReport: vi.fn().mockResolvedValue({
      markdown:
        "# GitArgo Workspace Analytics & Service Access Report\n\n**Report Period:** Q4 2026\n",
      metadata: {
        quarter: "Q4 2026",
        generatedAt: new Date().toISOString(),
        namespace: "default",
        totalRequests: 120,
        activeApps: 2,
        stacSearches: 45,
        stacMutations: 6
      }
    }),
    getCatalogCollections: vi.fn().mockResolvedValue({
      configured: false,
      hasExternalCatalog: false,
      externalCatalogUrl: null,
      hasPgstacDb: false,
      collections: []
    })
  };
});
