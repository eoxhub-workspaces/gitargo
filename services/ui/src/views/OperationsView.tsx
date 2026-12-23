import React, { useEffect, useState, useCallback, useMemo } from "react";
import {
  getOperationsTelemetry,
  clearHistoricTelemetry,
  getOperationsQuarterlyReport,
  OperationsTelemetryResponse,
  OperationsReportResponse
} from "../utils/api";
import Spinner from "../components/global/Spinner";
import toast from "react-hot-toast";
import {
  ServerIcon,
  DocumentTextIcon,
  TrashIcon,
  ArrowPathIcon,
  ShieldExclamationIcon,
  ExclamationTriangleIcon
} from "@heroicons/react/24/outline";

// Modals
import WorkloadFleetModal from "./operations/modals/WorkloadFleetModal";
import CrashDiagnosticsModal from "./operations/modals/CrashDiagnosticsModal";
import CertificatesModal from "./operations/modals/CertificatesModal";
import ResourceBaselineModal from "./operations/modals/ResourceBaselineModal";
import ClearHistoricModal from "../components/telemetry/ClearHistoricModal";
import QuarterlyReportModal from "../components/telemetry/QuarterlyReportModal";

// Dashboard Cards
import SystemReliabilityCards from "./operations/SystemReliabilityCards";
import LogErrorsCard from "./operations/LogErrorsCard";
import LatencyCard from "./operations/LatencyCard";
import EgressCard from "./operations/EgressCard";
import VulnerabilitiesCard from "./operations/VulnerabilitiesCard";
import JupyterSessionsCard from "./operations/JupyterSessionsCard";
import WorkflowsCard from "./operations/WorkflowsCard";

export const OperationsView: React.FC = () => {
  const [data, setData] = useState<OperationsTelemetryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Time range toggles (24h vs 30d)
  const [errorsTimeRange, setErrorsTimeRange] = useState<"24h" | "30d">("24h");
  const [latencyTimeRange, setLatencyTimeRange] = useState<"24h" | "30d">(
    "24h"
  );
  const [egressTimeRange, setEgressTimeRange] = useState<"24h" | "30d">("24h");
  const [jupyterTimeRange, setJupyterTimeRange] = useState<"24h" | "30d">(
    "24h"
  );
  const [workflowsTimeRange, setWorkflowsTimeRange] = useState<"24h" | "30d">(
    "24h"
  );

  // Modal states
  const [activeModal, setActiveModal] = useState<
    "pods" | "crashes" | "certs" | "resources" | null
  >(null);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearingHistoric, setClearingHistoric] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportData, setReportData] = useState<OperationsReportResponse | null>(
    null
  );
  const [selectedQuarter, setSelectedQuarter] = useState<string>("Q4 2026");

  const [authError, setAuthError] = useState<string | null>(null);
  const [disabledError, setDisabledError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await getOperationsTelemetry(undefined, "24h");
      setData(res);
      setAuthError(null);
      setDisabledError(null);
    } catch (err: any) {
      if (err?.response?.status === 403 || err?.response?.status === 401) {
        setAuthError(
          err.response?.data?.message ||
            "Not Authorized: Operations Dashboard requires an authorized workspace subgroup."
        );
      } else if (err?.response?.status === 404) {
        setDisabledError(
          err.response?.data?.message ||
            "Operations Dashboard is currently disabled on this instance."
        );
      } else {
        toast.error("Failed to load operations telemetry data");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleConfirmClearHistoric = async () => {
    try {
      setClearingHistoric(true);
      const result = await clearHistoricTelemetry(true, 30, "all");
      if (result.success) {
        toast.success(
          `Successfully cleared ${result.deletedCount} telemetry files and triggered live re-archiving`
        );
        setClearModalOpen(false);
        fetchData();
      } else {
        toast.error(`Clear failed: ${result.reason || "Unknown error"}`);
      }
    } catch {
      toast.error("Network error while clearing historic telemetry");
    } finally {
      setClearingHistoric(false);
    }
  };

  const fetchReport = async (quarter: string) => {
    try {
      setReportLoading(true);
      const report = await getOperationsQuarterlyReport(undefined, quarter);
      setReportData(report);
      toast.success(`Generated operations report for ${quarter}`);
    } catch {
      toast.error("Failed to generate quarterly operations report");
    } finally {
      setReportLoading(false);
    }
  };

  const summary = data?.summary || {
    totalPods: 0,
    runningPods: 0,
    totalRestarts: 0,
    totalErrors: 0,
    vulnerabilities: { critical: 0, high: 0, medium: 0, low: 0 },
    cpuUsageCores: 0,
    memoryUsageBytes: 0
  };

  const items = data?.items || [];
  const certificates = data?.certificates || [];
  const resourceSpikes = data?.resourceSpikes || [];
  const dailyHistory = data?.trends?.dailyHistory || [];

  // Active Failing Pods
  const failingPods = items.filter(
    (item) =>
      item.status !== "Terminated" &&
      (item.is_failing ||
        item.is_crashloop ||
        (item.status !== "Running" &&
          item.status !== "Succeeded" &&
          item.status !== "Completed"))
  );
  const crashLoopingPods = items.filter((item) => item.is_crashloop);

  const expiringCerts = certificates.filter(
    (c) => c.isExpiringSoon || c.isExpired
  );
  const hasSpikes = resourceSpikes.length > 0;
  const hasCriticalVulns = (summary.vulnerabilities?.critical || 0) > 0;
  const vulns = summary.vulnerabilities || {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0
  };

  const isCritical =
    failingPods.length > 0 || certificates.some((c) => c.isExpired);
  const isWarning =
    !isCritical && (hasSpikes || expiringCerts.length > 0 || hasCriticalVulns);

  // Workflows
  const workflows = data?.workflows || {
    total: 0,
    running: 0,
    succeeded: 0,
    failed: 0,
    totalCpuDurationSeconds: 0,
    totalMemoryDurationBytes: 0,
    hourlyTrend: [],
    dailyTrend: [],
    items: []
  };

  const workflowPoints =
    workflowsTimeRange === "24h"
      ? workflows.hourlyTrend && workflows.hourlyTrend.length > 0
        ? workflows.hourlyTrend
        : []
      : workflows.dailyTrend && workflows.dailyTrend.length > 0
        ? workflows.dailyTrend
        : [];

  // Log Errors
  const activeLogSource =
    errorsTimeRange === "24h"
      ? data?.trends?.hourlyLogErrors
      : data?.trends?.dailyLogErrors || data?.trends?.hourlyLogErrors;

  const rawLogPoints = activeLogSource?.points || [];
  const logPoints: any[] =
    rawLogPoints.length > 0
      ? rawLogPoints
      : dailyHistory.map((d) => ({
          time: d.label,
          timestamp: d.timestamp || 0,
          totalErrors: d.totalLogErrors || 0
        }));

  const activeLogPods: string[] = useMemo(() => {
    return (activeLogSource?.pods || []).filter(
      (p) => p && p !== "unknown" && p !== "totalErrors"
    );
  }, [activeLogSource?.pods]);

  const periodTotalErrors = logPoints.reduce(
    (sum: number, p: any) => sum + (Number(p.totalErrors) || 0),
    0
  );
  const displayedTotalErrors =
    periodTotalErrors > 0 ? periodTotalErrors : summary.totalErrors || 0;

  // Latency trends points
  const activeLatencySource =
    latencyTimeRange === "24h"
      ? data?.trends?.latencyTrend
      : data?.trends?.dailyLatency || data?.trends?.latencyTrend;

  const rawLatencyPoints = activeLatencySource?.points || [];
  const latencyPoints: any[] =
    rawLatencyPoints.length > 0
      ? rawLatencyPoints
      : dailyHistory.map((d) => ({
          time: d.label,
          timestamp: d.timestamp || 0,
          avgLatency: d.avgResponseTimeMs || 0
        }));

  const activeLatencyServices: string[] = useMemo(() => {
    return (activeLatencySource?.services || []).filter(
      (s) => s && s !== "unknown"
    );
  }, [activeLatencySource?.services]);

  const hasAnyRecordedLatency = latencyPoints.some((p: any) => {
    if (p.avgLatency && p.avgLatency > 0) return true;
    for (const svc of activeLatencyServices) {
      if (p[svc] && p[svc] > 0) return true;
    }
    return false;
  });

  const avgPeriodLatency =
    latencyPoints.length > 0
      ? latencyPoints.reduce(
          (acc: number, p: any) => acc + (p.avgLatency || 0),
          0
        ) / latencyPoints.length
      : 0;

  // Egress points
  const activeEgressSource =
    egressTimeRange === "24h"
      ? data?.trends?.egressTrend
      : data?.trends?.dailyEgress || data?.trends?.egressTrend;

  const rawEgressPoints = activeEgressSource?.points || [];
  const egressPoints: any[] =
    rawEgressPoints.length > 0
      ? rawEgressPoints
      : dailyHistory.map((d) => ({
          time: d.label,
          timestamp: d.timestamp || 0,
          totalEgressBytes: d.networkEgressBytes || 0
        }));

  const activeEgressWorkloads: string[] = useMemo(() => {
    return (activeEgressSource?.workloads || []).filter(
      (w) => w && w !== "unknown"
    );
  }, [activeEgressSource?.workloads]);

  const totalRecordedEgress = egressPoints.reduce(
    (acc: number, p: any) => acc + (Number(p.totalEgressBytes) || 0),
    0
  );
  const hasAnyRecordedEgress = totalRecordedEgress > 0;

  // Daily vulnerabilities data
  const dailyVulnsData = dailyHistory.map((d) => ({
    time: d.label,
    date: d.date,
    timestamp: d.timestamp || 0,
    critical: d.vulnerabilities?.critical || 0,
    high: d.vulnerabilities?.high || 0,
    medium: d.vulnerabilities?.medium || 0,
    low: d.vulnerabilities?.low || 0,
    total:
      (d.vulnerabilities?.critical || 0) +
      (d.vulnerabilities?.high || 0) +
      (d.vulnerabilities?.medium || 0) +
      (d.vulnerabilities?.low || 0)
  }));

  if (authError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center">
        <div className="bg-red-50 p-4 rounded-full border border-red-200 mb-4">
          <ShieldExclamationIcon className="w-8 h-8 text-red-600" />
        </div>
        <h2 className="text-xl font-bold text-gray-900 mb-2">Not Authorized</h2>
        <p className="text-gray-600 max-w-md text-sm">{authError}</p>
      </div>
    );
  }

  if (disabledError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center">
        <div className="bg-amber-50 p-4 rounded-full border border-amber-200 mb-4">
          <ExclamationTriangleIcon className="w-8 h-8 text-amber-600" />
        </div>
        <h2 className="text-xl font-bold text-gray-900 mb-2">
          Feature Not Enabled
        </h2>
        <p className="text-gray-600 max-w-md text-sm">{disabledError}</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex justify-center items-center h-full min-h-[400px]">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6 overflow-y-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-gray-200 pb-5">
        <div>
          <div className="flex items-center space-x-3">
            <h1 className="text-2xl font-bold text-[#004170]">
              Operations Dashboard
            </h1>
            <span className="flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-100 text-[#004170] border border-blue-200">
              <span className="w-2 h-2 mr-1.5 bg-[#004170] rounded-full animate-pulse" />
              Live Workspace Telemetry
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Real-time infrastructure health, pod crashes, ingress latency, and
            security observability
          </p>
        </div>

        <div className="flex items-center space-x-3">
          <button
            type="button"
            onClick={fetchData}
            className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-2xs text-xs font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none transition-colors"
          >
            <ArrowPathIcon className="h-4 w-4 mr-1.5 text-gray-500" />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => setClearModalOpen(true)}
            className="inline-flex items-center px-3 py-2 border border-rose-200 shadow-2xs text-xs font-medium rounded-md text-rose-700 bg-rose-50 hover:bg-rose-100 focus:outline-none transition-colors"
            title="Clear and re-archive historical cold telemetry stored on S3"
          >
            <TrashIcon className="h-4 w-4 mr-1.5 text-rose-600" />
            Clear Historic Data
          </button>

          <button
            type="button"
            onClick={() => {
              setReportModalOpen(true);
            }}
            className="inline-flex items-center px-3.5 py-2 border border-transparent text-xs font-semibold rounded-md shadow-sm text-white bg-[#004170] hover:bg-[#003155] focus:outline-none transition-colors"
          >
            <DocumentTextIcon className="h-4 w-4 mr-1.5 text-white" />
            Quarterly Report
          </button>
        </div>
      </div>

      {/* KPI Cards & Reliability Alerts */}
      <SystemReliabilityCards
        isCritical={isCritical}
        isWarning={isWarning}
        failingPodsCount={failingPods.length}
        crashLoopingPodsCount={crashLoopingPods.length}
        expiringCertsCount={expiringCerts.length}
        runningPods={summary.runningPods}
        totalPods={summary.totalPods}
        totalRestarts={summary.totalRestarts}
        certificatesCount={certificates.length}
        hasSpikes={hasSpikes}
        cpuUsageCores={summary.cpuUsageCores}
        memoryUsageBytes={summary.memoryUsageBytes}
        onOpenModal={(modal) => setActiveModal(modal)}
      />

      {/* Observability Section Header */}
      <div className="flex items-center space-x-2 pt-2 border-t border-gray-100">
        <ServerIcon className="h-5 w-5 text-[#004170]" />
        <h2 className="text-base font-bold text-gray-900">
          Workspace Telemetry &amp; Log Analysis
        </h2>
        <span className="text-xs text-gray-400">| Cluster telemetry feeds</span>
      </div>

      {/* Metric Charts */}
      <LogErrorsCard
        timeRange={errorsTimeRange}
        onTimeRangeChange={setErrorsTimeRange}
        logPoints={logPoints}
        activeLogPods={activeLogPods}
        displayedTotalErrors={displayedTotalErrors}
      />

      <LatencyCard
        timeRange={latencyTimeRange}
        onTimeRangeChange={setLatencyTimeRange}
        latencyPoints={latencyPoints}
        activeLatencyServices={activeLatencyServices}
        hasAnyRecordedLatency={hasAnyRecordedLatency}
        avgPeriodLatency={avgPeriodLatency}
      />

      <EgressCard
        timeRange={egressTimeRange}
        onTimeRangeChange={setEgressTimeRange}
        egressPoints={egressPoints}
        activeEgressWorkloads={activeEgressWorkloads}
        hasAnyRecordedEgress={hasAnyRecordedEgress}
        totalRecordedEgress={totalRecordedEgress}
      />

      <VulnerabilitiesCard
        vulns={vulns}
        dailyVulnsData={dailyVulnsData}
        items={items}
      />

      <JupyterSessionsCard
        timeRange={jupyterTimeRange}
        onTimeRangeChange={setJupyterTimeRange}
        items={items}
        trends={data?.trends}
      />

      {(workflows.total > 0 ||
        (workflows.items && workflows.items.length > 0)) && (
        <WorkflowsCard
          timeRange={workflowsTimeRange}
          onTimeRangeChange={setWorkflowsTimeRange}
          workflows={workflows}
          workflowPoints={workflowPoints}
        />
      )}

      {/* Modals */}
      <WorkloadFleetModal
        isOpen={activeModal === "pods"}
        onClose={() => setActiveModal(null)}
        items={items}
      />

      <CrashDiagnosticsModal
        isOpen={activeModal === "crashes"}
        onClose={() => setActiveModal(null)}
        items={items}
        failingPods={failingPods}
        crashLoopingPods={crashLoopingPods}
        totalRestarts={summary.totalRestarts}
      />

      <CertificatesModal
        isOpen={activeModal === "certs"}
        onClose={() => setActiveModal(null)}
        certificates={certificates}
      />

      <ResourceBaselineModal
        isOpen={activeModal === "resources"}
        onClose={() => setActiveModal(null)}
        cpuUsageCores={summary.cpuUsageCores}
        memoryUsageBytes={summary.memoryUsageBytes}
        hasSpikes={hasSpikes}
        resourceSpikes={resourceSpikes}
        items={items}
      />

      <ClearHistoricModal
        isOpen={clearModalOpen}
        onClose={() => !clearingHistoric && setClearModalOpen(false)}
        onConfirm={handleConfirmClearHistoric}
        loading={clearingHistoric}
        bucketName={data?.coldStorage?.bucket}
        type="operations"
      />

      <QuarterlyReportModal
        isOpen={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        title="Quarterly Operations & Reliability Report"
        type="operations"
        selectedQuarter={selectedQuarter}
        onQuarterChange={setSelectedQuarter}
        onGenerate={fetchReport}
        loading={reportLoading}
        reportData={reportData}
      />
    </div>
  );
};

export default OperationsView;
