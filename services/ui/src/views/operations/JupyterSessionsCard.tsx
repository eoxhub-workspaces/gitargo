import React, { useState } from "react";
import { CommandLineIcon } from "@heroicons/react/24/outline";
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
import { OperationMetricItem } from "../../utils/api";
import {
  formatBytes,
  formatUptime,
  parseResourceMemory
} from "../../utils/formatters";

export interface JupyterSessionsCardProps {
  timeRange: "24h" | "30d";
  onTimeRangeChange: (r: "24h" | "30d") => void;
  jupyterSessionsData: any[];
  items: OperationMetricItem[];
}

export const JupyterSessionsCard: React.FC<JupyterSessionsCardProps> = ({
  timeRange,
  onTimeRangeChange,
  jupyterSessionsData,
  items
}) => {
  const [metricMode, setMetricMode] = useState<
    "sessions" | "cpu" | "mem" | "all"
  >("sessions");

  // Identify active worker pods
  const activeJupyterSessions = items.filter(
    (i) =>
      i.jupyter_user ||
      i.pod.startsWith("jupyter-") ||
      i.pod.includes("-worker-") ||
      (i.container && (i.container === "notebook" || i.container === "jupyter"))
  );

  const totalCpuLimits = activeJupyterSessions.reduce(
    (acc, i) => acc + (i.cpu_limit ? parseFloat(i.cpu_limit) || 0 : 0),
    0
  );
  const totalMemoryLimitsBytes = activeJupyterSessions.reduce(
    (acc, i) => acc + parseResourceMemory(i.memory_limit),
    0
  );
  const totalGpuLimits = activeJupyterSessions.reduce(
    (acc, i) => acc + (i.gpu_limit ? parseInt(i.gpu_limit, 10) || 0 : 0),
    0
  );

  const jupyterMetricSessions =
    timeRange === "30d" && jupyterSessionsData.length > 0
      ? jupyterSessionsData.reduce(
          (acc, d) => Math.max(acc, d.sessions || 0),
          0
        )
      : activeJupyterSessions.length;

  const jupyterMetricCpu =
    timeRange === "30d" && jupyterSessionsData.length > 0
      ? `${jupyterSessionsData.reduce((acc, d) => Math.max(acc, d.cpuLimit || 0), 0).toFixed(1)} Cores`
      : `${totalCpuLimits.toFixed(1)} Cores`;

  const jupyterMetricMem =
    timeRange === "30d" && jupyterSessionsData.length > 0
      ? `${jupyterSessionsData.reduce((acc, d) => Math.max(acc, d.memLimitGb || 0), 0).toFixed(1)} GB`
      : formatBytes(totalMemoryLimitsBytes);

  const jupyterMetrics = [
    {
      id: "sessions",
      label: "Sessions",
      value: jupyterMetricSessions.toString(),
      sublabel: timeRange === "30d" ? "30d peak users" : "active pods",
      color: "#004170"
    },
    {
      id: "cpu",
      label: "CPU (Limits / Usage)",
      value: jupyterMetricCpu,
      sublabel: "cores allocated",
      color: "#0284c7"
    },
    {
      id: "mem",
      label: "RAM (Limits / Usage)",
      value: jupyterMetricMem,
      sublabel: "memory allocated",
      color: "#7c3aed"
    },
    {
      id: "all",
      label: "Allocated GPUs",
      value: `${totalGpuLimits} GPU${totalGpuLimits === 1 ? "" : "s"}`,
      sublabel: "hardware accelerators",
      color: "#10b981"
    }
  ];

  return (
    <MetricChartCard
      title="JupyterLab User Sessions (JupyterHub)"
      subtitle="Active single-user notebook servers, resource limits, and image distribution"
      badge={
        activeJupyterSessions.length > 0
          ? {
              text: `${activeJupyterSessions.length} Active Session${
                activeJupyterSessions.length > 1 ? "s" : ""
              }`,
              variant: "success"
            }
          : { text: "No Active Sessions", variant: "neutral" }
      }
      iconColor="#f59e0b"
      icon={<CommandLineIcon className="h-5 w-5" />}
      hasRangeToggle
      timeRange={timeRange}
      onTimeRangeChange={onTimeRangeChange}
      metrics={jupyterMetrics}
      activeMetric={metricMode}
      onSelectMetric={(id) => setMetricMode(id as any)}
      bottomContent={
        activeJupyterSessions.length > 0 && (
          <div className="space-y-2 pt-1">
            <span className="text-xs font-bold text-gray-700 uppercase tracking-wider">
              Active User Workloads
            </span>
            <div className="overflow-x-auto max-h-56 overflow-y-auto">
              <table className="min-w-full text-xs">
                <thead className="text-[11px] text-gray-500 border-b border-gray-100 bg-gray-50">
                  <tr>
                    <th className="py-1 px-2 text-left">User</th>
                    <th className="py-1 px-2 text-left">Worker Pod</th>
                    <th className="py-1 px-2 text-left">Container Image</th>
                    <th className="py-1 px-2 text-left">Allocated Limits</th>
                    <th className="py-1 px-2 text-left">Uptime</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {activeJupyterSessions.map((session, idx) => {
                    const user =
                      session.jupyter_user ||
                      session.pod
                        .replace(/^jupyter-/, "")
                        .split("-worker-")[0] ||
                      "user";
                    const isGpu =
                      session.gpu_limit && parseInt(session.gpu_limit, 10) > 0;

                    return (
                      <tr key={idx} className="hover:bg-gray-50">
                        <td className="py-1.5 px-2 font-semibold text-gray-900">
                          {user}
                        </td>
                        <td
                          className="py-1.5 px-2 font-mono text-gray-600 truncate max-w-xs"
                          title={session.pod}
                        >
                          {session.pod}
                        </td>
                        <td
                          className="py-1.5 px-2 font-mono text-[11px] text-gray-500 truncate max-w-[200px]"
                          title={session.image_version || "default"}
                        >
                          {session.image_version || "default"}
                        </td>
                        <td className="py-1.5 px-2">
                          <div className="flex items-center space-x-1.5 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-blue-100 text-blue-800 font-mono">
                              {session.cpu_limit
                                ? `${session.cpu_limit} CPU`
                                : "1 CPU"}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-purple-100 text-purple-800 font-mono">
                              {session.memory_limit || "2G"}
                            </span>
                            {isGpu && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-100 text-emerald-800 font-bold font-mono">
                                {session.gpu_limit} GPU
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-gray-500 font-mono">
                          {formatUptime(session.uptime_seconds)}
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
      {jupyterSessionsData.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-48 text-center p-4">
          <span className="text-sm font-medium text-gray-500">
            No JupyterLab user sessions recorded
          </span>
          <span className="text-xs text-gray-400 mt-1">
            Worker pods spawn dynamically as users launch workspaces in
            JupyterHub
          </span>
        </div>
      ) : (
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={jupyterSessionsData}
              margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="time" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {metricMode === "sessions" && (
                <Bar
                  dataKey="sessions"
                  name="Concurrent Sessions"
                  fill="#004170"
                  radius={[4, 4, 0, 0]}
                />
              )}
              {metricMode === "cpu" && (
                <>
                  <Bar
                    dataKey="cpuUsage"
                    name="CPU Usage (Cores)"
                    fill="#0284c7"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="cpuLimit"
                    name="CPU Limit (Cores)"
                    fill="#93c5fd"
                    radius={[4, 4, 0, 0]}
                  />
                </>
              )}
              {metricMode === "mem" && (
                <>
                  <Bar
                    dataKey="memUsageGb"
                    name="RAM Usage (GB)"
                    fill="#7c3aed"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="memLimitGb"
                    name="RAM Limit (GB)"
                    fill="#c4b5fd"
                    radius={[4, 4, 0, 0]}
                  />
                </>
              )}
              {metricMode === "all" && (
                <>
                  <Bar
                    dataKey="cpuUsage"
                    name="CPU Usage (Cores)"
                    fill="#0284c7"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="cpuLimit"
                    name="CPU Limit (Cores)"
                    fill="#93c5fd"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="memUsageGb"
                    name="RAM Usage (GB)"
                    fill="#7c3aed"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="memLimitGb"
                    name="RAM Limit (GB)"
                    fill="#c4b5fd"
                    radius={[4, 4, 0, 0]}
                  />
                </>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </MetricChartCard>
  );
};

export default JupyterSessionsCard;
