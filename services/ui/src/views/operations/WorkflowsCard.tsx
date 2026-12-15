import React, { useState, useMemo } from "react";
import { PlayIcon } from "@heroicons/react/24/outline";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from "recharts";
import MetricChartCard from "../../components/MetricChartCard";
import { formatBytes, formatUptime } from "../../utils/formatters";

export interface WorkflowsCardProps {
  timeRange: "24h" | "30d";
  onTimeRangeChange: (r: "24h" | "30d") => void;
  workflows: {
    total: number;
    running: number;
    succeeded: number;
    failed: number;
    totalCpuDurationSeconds: number;
    totalMemoryDurationBytes: number;
    hourlyTrend?: any[];
    dailyTrend?: any[];
    items?: any[];
  };
  workflowPoints: any[];
}

export const WorkflowsCard: React.FC<WorkflowsCardProps> = ({
  timeRange,
  onTimeRangeChange,
  workflows,
  workflowPoints
}) => {
  const [activeMetric, setActiveMetric] = useState<
    "all" | "succeeded" | "running" | "failed" | "cpu" | "mem"
  >("all");

  const is24h = timeRange === "24h";

  // Filter items based on timeRange
  const displayedItems = useMemo(() => {
    const rawItems = workflows.items || [];
    if (!is24h) return rawItems;

    const cutoff = Date.now() - 24 * 3600 * 1000;
    return rawItems.filter((wf: any) => {
      if (wf.phase === "Running") return true;
      const t = new Date(wf.startedAt || 0).getTime();
      return t >= cutoff;
    });
  }, [workflows.items, is24h]);

  // Dynamically compute totals and runtimes according to timeRange
  const totalRuns = useMemo(() => {
    if (is24h) {
      const pointTotal = (workflows.hourlyTrend || []).reduce(
        (sum, p) => sum + (p.total || 0),
        0
      );
      return pointTotal > 0 ? pointTotal : displayedItems.length;
    }
    return workflows.total;
  }, [is24h, workflows.hourlyTrend, workflows.total, displayedItems.length]);

  const runningRuns = useMemo(() => {
    if (is24h) {
      return displayedItems.filter((wf: any) => wf.phase === "Running").length;
    }
    return workflows.running;
  }, [is24h, displayedItems, workflows.running]);

  const succeededRuns = useMemo(() => {
    if (is24h) {
      const pointSucc = (workflows.hourlyTrend || []).reduce(
        (sum, p) => sum + (p.succeeded || 0),
        0
      );
      return pointSucc > 0
        ? pointSucc
        : displayedItems.filter((wf: any) => wf.phase === "Succeeded").length;
    }
    return workflows.succeeded;
  }, [is24h, workflows.hourlyTrend, workflows.succeeded, displayedItems]);

  const failedRuns = useMemo(() => {
    if (is24h) {
      const pointFail = (workflows.hourlyTrend || []).reduce(
        (sum, p) => sum + (p.failed || 0),
        0
      );
      return pointFail > 0
        ? pointFail
        : displayedItems.filter(
            (wf: any) => wf.phase === "Failed" || wf.phase === "Error"
          ).length;
    }
    return workflows.failed;
  }, [is24h, workflows.hourlyTrend, workflows.failed, displayedItems]);

  const totalCpuDuration = useMemo(() => {
    if (is24h) {
      const pointCpu = (workflows.hourlyTrend || []).reduce(
        (sum, p) => sum + (p.cpuDurationSeconds || 0),
        0
      );
      return pointCpu > 0
        ? pointCpu
        : displayedItems.reduce(
            (sum, wf: any) => sum + (wf.cpuDurationSeconds || 0),
            0
          );
    }
    return workflows.totalCpuDurationSeconds;
  }, [
    is24h,
    workflows.hourlyTrend,
    workflows.totalCpuDurationSeconds,
    displayedItems
  ]);

  const totalMemoryDuration = useMemo(() => {
    if (is24h) {
      const pointMem = (workflows.hourlyTrend || []).reduce(
        (sum, p) => sum + (p.memoryDurationBytes || 0),
        0
      );
      return pointMem > 0
        ? pointMem
        : displayedItems.reduce(
            (sum, wf: any) => sum + (wf.memoryDurationBytes || 0),
            0
          );
    }
    return workflows.totalMemoryDurationBytes;
  }, [
    is24h,
    workflows.hourlyTrend,
    workflows.totalMemoryDurationBytes,
    displayedItems
  ]);

  const workflowMetrics = [
    {
      id: "all",
      label: "Pipeline Runs",
      value: totalRuns.toString(),
      sublabel: timeRange === "30d" ? "30d executions" : "24h executions",
      color: "#004170"
    },
    {
      id: "cpu",
      label: "Cumulative CPU Time",
      value: formatUptime(totalCpuDuration || 0),
      sublabel: "core compute duration",
      color: "#0284c7"
    },
    {
      id: "mem",
      label: "Cumulative RAM Time",
      value: formatBytes(totalMemoryDuration || 0),
      sublabel: "working set duration",
      color: "#8b5cf6"
    }
  ];

  return (
    <MetricChartCard
      title="Argo Workflows Execution & Resource Runtimes"
      subtitle="Batch workflow and processing pipeline executions, lifecycle status, container images, and compute resources"
      badge={
        runningRuns > 0
          ? { text: `${runningRuns} Executing`, variant: "info" }
          : failedRuns > 0
            ? {
                text: `${failedRuns} Failed Workflows`,
                variant: "warning"
              }
            : { text: `${totalRuns} Processed`, variant: "success" }
      }
      summaryCount={totalRuns}
      summaryLabel="runs"
      iconColor="#0284c7"
      icon={<PlayIcon className="h-5 w-5" />}
      hasRangeToggle
      timeRange={timeRange}
      onTimeRangeChange={onTimeRangeChange}
      metrics={workflowMetrics}
      activeMetric={activeMetric}
      onSelectMetric={(id) => setActiveMetric(id as any)}
      bottomContent={
        displayedItems.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="flex justify-between items-center border-b border-gray-100 pb-1.5 px-1">
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                  Workflow Executions &amp; Containers
                </span>
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    timeRange === "30d"
                      ? "bg-purple-100 text-purple-800 border border-purple-200"
                      : "bg-blue-100 text-blue-800 border border-blue-200"
                  }`}
                >
                  {timeRange === "30d" ? "30d" : "24h"}
                </span>
              </div>
              <span className="text-[11px] text-gray-400 font-mono">
                {displayedItems.length}{" "}
                {displayedItems.length === 1 ? "workflow" : "workflows"}
              </span>
            </div>

            <div className="overflow-x-auto max-h-56 overflow-y-auto">
              <table className="min-w-full divide-y divide-gray-200 text-xs">
                <thead className="bg-gray-50 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-2 px-3 text-left">Workflow / Creator</th>
                    <th className="py-2 px-3 text-left">Phase</th>
                    <th className="py-2 px-3 text-left">Duration</th>
                    <th className="py-2 px-3 text-left">Container Image</th>
                    <th className="py-2 px-3 text-left">Allocated Resources</th>
                    <th className="py-2 px-3 text-left">Compute Consumed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-mono">
                  {displayedItems.slice(0, 25).map((wf: any, idx: number) => {
                    const isRunning = wf.phase === "Running";
                    const statusBg =
                      wf.phase === "Succeeded"
                        ? "bg-emerald-100 text-emerald-800"
                        : isRunning
                          ? "bg-blue-100 text-blue-800 animate-pulse"
                          : wf.phase === "Failed" || wf.phase === "Error"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-gray-100 text-gray-700";

                    const cpuLim = wf.cpu_limit || wf.cpu_request;
                    const memLim = wf.memory_limit || wf.memory_request;
                    const allocCpu = cpuLim ? `${cpuLim} CPU` : "Default";
                    const allocMem = memLim ? `${memLim} RAM` : "Default";

                    return (
                      <tr
                        key={idx}
                        className="hover:bg-gray-50 transition-colors"
                      >
                        <td className="py-2 px-3">
                          <span
                            className="font-bold text-gray-900 block truncate max-w-xs"
                            title={wf.name}
                          >
                            {wf.name}
                          </span>
                          <span className="text-[11px] text-gray-400 font-sans block">
                            User: {wf.user || "system"}
                          </span>
                          {wf.startedAt && (
                            <span className="text-[10px] text-gray-400 font-sans block">
                              Started:{" "}
                              {new Date(wf.startedAt).toLocaleString([], {
                                dateStyle: "short",
                                timeStyle: "short"
                              })}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-sans">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBg}`}
                          >
                            {wf.phase}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-gray-700">
                          {wf.durationSeconds > 0
                            ? formatUptime(wf.durationSeconds)
                            : wf.duration || "N/A"}
                        </td>
                        <td
                          className="py-2 px-3 text-gray-600 font-mono text-[11px] max-w-[200px] truncate"
                          title={wf.image || "default"}
                        >
                          {wf.image ? wf.image.split("/").pop() : "default"}
                        </td>
                        <td className="py-2 px-3 text-gray-700">
                          <div className="flex items-center space-x-1.5 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-blue-50 text-blue-700 border border-blue-200">
                              {allocCpu}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-purple-50 text-purple-700 border border-purple-200">
                              {allocMem}
                            </span>
                          </div>
                        </td>
                        <td className="py-2 px-3 text-gray-700">
                          <div>
                            CPU: {formatUptime(wf.cpuDurationSeconds || 0)}
                          </div>
                          <div>
                            RAM: {formatBytes(wf.memoryDurationBytes || 0)}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      }
    >
      <div className="h-60 w-full">
        {workflowPoints.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-4">
            <span className="text-sm font-medium text-gray-500">
              No Argo workflow executions completed in this time range
            </span>
            <span className="text-xs text-gray-400 mt-1">
              Workflow runs submitted via GitArgo or CLI will appear
              automatically
            </span>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={workflowPoints}
              margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="time" tick={{ fontSize: 10 }} />
              <YAxis
                allowDecimals={activeMetric === "cpu" || activeMetric === "mem"}
                tick={{ fontSize: 10 }}
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload || !payload.length) return null;
                  const pt = payload[0]?.payload;
                  return (
                    <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-lg text-xs space-y-1">
                      <p className="font-bold text-gray-900 border-b border-gray-100 pb-1">
                        {label} {pt.date ? `(${pt.date})` : ""}
                      </p>
                      <div className="flex justify-between space-x-3 text-blue-700">
                        <span>Total Runs:</span>
                        <span className="font-bold">{pt.total || 0}</span>
                      </div>
                      <div className="flex justify-between space-x-3 text-emerald-700">
                        <span>Succeeded:</span>
                        <span className="font-bold">{pt.succeeded || 0}</span>
                      </div>
                      <div className="flex justify-between space-x-3 text-rose-700">
                        <span>Failed:</span>
                        <span className="font-bold">{pt.failed || 0}</span>
                      </div>
                      <div className="flex justify-between space-x-3 text-purple-700 pt-1 border-t border-gray-100">
                        <span>CPU Runtime:</span>
                        <span className="font-bold">
                          {formatUptime(pt.cpuDurationSeconds || 0)}
                        </span>
                      </div>
                      <div className="flex justify-between space-x-3 text-purple-700">
                        <span>RAM Runtime:</span>
                        <span className="font-bold">
                          {formatBytes(pt.memoryDurationBytes || 0)}
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {(activeMetric === "all" || activeMetric === "succeeded") && (
                <Bar
                  dataKey="succeeded"
                  name="Succeeded"
                  stackId={activeMetric === "all" ? "a" : undefined}
                  fill="#10b981"
                />
              )}
              {(activeMetric === "all" || activeMetric === "running") && (
                <Bar
                  dataKey="running"
                  name="Running"
                  stackId={activeMetric === "all" ? "a" : undefined}
                  fill="#0284c7"
                />
              )}
              {(activeMetric === "all" || activeMetric === "failed") && (
                <Bar
                  dataKey="failed"
                  name="Failed"
                  stackId={activeMetric === "all" ? "a" : undefined}
                  fill="#ef4444"
                  radius={[4, 4, 0, 0]}
                />
              )}
              {activeMetric === "cpu" && (
                <Bar
                  dataKey="cpuDurationSeconds"
                  name="CPU Runtime (sec)"
                  fill="#0284c7"
                  radius={[4, 4, 0, 0]}
                />
              )}
              {activeMetric === "mem" && (
                <Bar
                  dataKey="memoryDurationBytes"
                  name="RAM Runtime (bytes)"
                  fill="#8b5cf6"
                  radius={[4, 4, 0, 0]}
                />
              )}
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </MetricChartCard>
  );
};

export default WorkflowsCard;
