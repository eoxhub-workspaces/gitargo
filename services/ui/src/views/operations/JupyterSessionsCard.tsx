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
  parseResourceMemory,
  formatResourceMemory
} from "../../utils/formatters";

export interface JupyterSessionsCardProps {
  timeRange: "24h" | "30d";
  onTimeRangeChange: (r: "24h" | "30d") => void;
  items: OperationMetricItem[];
  trends?: any;
}

export const JupyterSessionsCard: React.FC<JupyterSessionsCardProps> = ({
  timeRange,
  onTimeRangeChange,
  items,
  trends
}) => {
  const [metricMode, setMetricMode] = useState<
    "sessions" | "cpu" | "mem" | "all"
  >("sessions");

  // JupyterLab Live User Sessions (jupyter-<username>-worker)
  const jupyterSessions = items.filter(
    (item) =>
      item.pod &&
      (item.pod.startsWith("jupyter-") || Boolean(item.jupyter_user)) &&
      item.status !== "Terminated"
  );

  const uniqueJupyterUsers = new Set(
    jupyterSessions.map(
      (j) =>
        j.jupyter_user || j.pod.replace(/^jupyter-(.+?)(?:-worker)?$/, "$1")
    )
  ).size;

  const totalGpus = jupyterSessions.reduce((acc, j) => {
    const gpuNum = parseInt(j.gpu_limit || "0", 10);
    return acc + (isNaN(gpuNum) ? 0 : gpuNum);
  }, 0);

  let totalJupyterReqCpu = 0;
  let totalJupyterLimCpu = 0;
  let totalJupyterReqMemBytes = 0;
  let totalJupyterLimMemBytes = 0;

  for (const s of jupyterSessions) {
    if (s.cpu_request) {
      const v = parseFloat(s.cpu_request);
      if (!isNaN(v))
        totalJupyterReqCpu += s.cpu_request.endsWith("m") ? v / 1000 : v;
    }
    if (s.cpu_limit) {
      const v = parseFloat(s.cpu_limit);
      if (!isNaN(v))
        totalJupyterLimCpu += s.cpu_limit.endsWith("m") ? v / 1000 : v;
    }
    if (s.memory_request) {
      totalJupyterReqMemBytes += parseResourceMemory(s.memory_request);
    }
    if (s.memory_limit) {
      totalJupyterLimMemBytes += parseResourceMemory(s.memory_limit);
    }
  }

  // Points based on timeRange
  const jupyterPoints: any[] =
    timeRange === "24h"
      ? trends?.hourlyJupyterSessions?.points ||
        trends?.jupyterSessions?.points ||
        []
      : trends?.dailyJupyterSessions?.points ||
        trends?.jupyterSessions?.points ||
        [];

  const peakJupyterSessions = Math.max(
    0,
    ...jupyterPoints.map((p: any) => p.sessions || 0)
  );
  const peakAllocCpu = Math.max(
    0,
    ...jupyterPoints.map((p: any) => p.cpuLimit || 0)
  );
  const peakUsedCpu = Math.max(
    0,
    ...jupyterPoints.map((p: any) => p.cpuUsage || 0)
  );
  const peakAllocMemGb = Math.max(
    0,
    ...jupyterPoints.map((p: any) => p.memLimitGb || 0)
  );
  const peakUsedMemGb = Math.max(
    0,
    ...jupyterPoints.map((p: any) => p.memUsageGb || 0)
  );

  // Displayed list based on timeRange
  const displayedJupyterList: any[] =
    timeRange === "24h"
      ? trends?.hourlyJupyterSessions?.items ||
        trends?.jupyterSessions?.items24h ||
        jupyterSessions
      : trends?.dailyJupyterSessions?.items ||
        trends?.jupyterSessions?.items30d ||
        jupyterSessions;

  const displayJupyterSessions =
    timeRange === "24h"
      ? jupyterSessions.length > 0
        ? jupyterSessions.length
        : peakJupyterSessions
      : peakJupyterSessions > 0
        ? peakJupyterSessions
        : jupyterSessions.length;

  const displayJupyterCpuText =
    timeRange === "24h"
      ? totalJupyterLimCpu > 0
        ? `${totalJupyterLimCpu.toFixed(1)} C (${totalJupyterReqCpu.toFixed(1)} Req)`
        : `${peakAllocCpu.toFixed(1)} C`
      : `${peakAllocCpu.toFixed(1)} C Limit (${peakUsedCpu.toFixed(1)} C Used)`;

  const displayJupyterMemText =
    timeRange === "24h"
      ? totalJupyterLimMemBytes > 0
        ? `${formatBytes(totalJupyterLimMemBytes)} (${totalJupyterReqMemBytes > 0 ? formatBytes(totalJupyterReqMemBytes) : "0 B"} Req)`
        : `${peakAllocMemGb.toFixed(1)} GB`
      : `${peakAllocMemGb.toFixed(1)} GB Limit (${peakUsedMemGb.toFixed(1)} GB Used)`;

  const jupyterMetrics = [
    {
      id: "sessions",
      label: "Sessions:",
      value: displayJupyterSessions.toString(),
      sublabel: timeRange === "30d" ? "30d peak users" : "active pods",
      color: "#4f46e5"
    },
    {
      id: "cpu",
      label: "CPU (Alloc / Used):",
      value: displayJupyterCpuText,
      sublabel: "cores allocated",
      color: "#0284c7"
    },
    {
      id: "mem",
      label: "RAM (Alloc / Used):",
      value: displayJupyterMemText,
      sublabel: "memory allocated",
      color: "#7c3aed"
    },
    {
      id: "all",
      label: "Reserved & Used:",
      value: "Side-by-Side",
      sublabel: "resource comparison",
      color: "#6366f1"
    }
  ];

  return (
    <MetricChartCard
      title="JupyterLab User Sessions (JupyterHub)"
      subtitle="Interactive computing environments spawned by users inside workspace namespace"
      badge={{
        text:
          displayJupyterSessions > 0
            ? `${displayJupyterSessions} ${
                timeRange === "24h" && jupyterSessions.length > 0
                  ? "Active"
                  : "Recorded"
              } ${displayJupyterSessions === 1 ? "Session" : "Sessions"}`
            : "Idle",
        variant: displayJupyterSessions > 0 ? "success" : "neutral"
      }}
      summaryCount={displayJupyterSessions}
      summaryLabel="sessions"
      iconColor="#4f46e5"
      icon={<CommandLineIcon className="h-4 w-4" />}
      hasRangeToggle
      timeRange={timeRange}
      onTimeRangeChange={onTimeRangeChange}
      metrics={jupyterMetrics}
      activeMetric={metricMode}
      onSelectMetric={(id) => setMetricMode(id as any)}
      borderClassName="border-indigo-100"
      bottomContent={
        <div className="bg-white rounded-lg border border-gray-200 shadow-2xs overflow-hidden pt-1 space-y-2">
          <div className="flex justify-between items-center border-b border-gray-100 pb-1.5 px-3 pt-2">
            <div className="flex items-center space-x-2">
              <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">
                User Notebook Sessions
              </h4>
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
              {displayedJupyterList.length}{" "}
              {displayedJupyterList.length === 1 ? "session" : "sessions"} (
              {uniqueJupyterUsers} {uniqueJupyterUsers === 1 ? "user" : "users"}
              {totalGpus > 0 ? ` • ${totalGpus} GPU` : ""})
            </span>
          </div>

          {displayedJupyterList.length > 0 ? (
            <div className="overflow-x-auto max-h-56 overflow-y-auto">
              <table className="min-w-full divide-y divide-gray-200 text-xs">
                <thead className="bg-gray-50 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="px-4 py-2.5 text-left">User / Worker Pod</th>
                    <th className="px-4 py-2.5 text-left">Status</th>
                    <th className="px-4 py-2.5 text-left">
                      Allocated Resources
                    </th>
                    <th className="px-4 py-2.5 text-left">Usage</th>
                    <th className="px-4 py-2.5 text-left">Image Version</th>
                    <th className="px-4 py-2.5 text-left">
                      Session Duration / Uptime
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white">
                  {displayedJupyterList.map((session: any, idx: number) => {
                    const username =
                      session.jupyter_user ||
                      session.pod.replace(/^jupyter-(.+?)(?:-worker)?$/, "$1");
                    const memReq = formatResourceMemory(session.memory_request);
                    const memLim = formatResourceMemory(session.memory_limit);
                    const memText =
                      session.memory_request || session.memory_limit
                        ? `${memReq} / ${memLim}`
                        : "Default";
                    const cpuText =
                      session.cpu_request || session.cpu_limit
                        ? `${session.cpu_request || "0"} / ${session.cpu_limit || "unlimited"}`
                        : "Default";
                    const gpuText =
                      session.gpu_limit && session.gpu_limit !== "0"
                        ? ` • ${session.gpu_limit} GPU`
                        : "";

                    const isRunning = session.status === "Running";
                    const statusBg = isRunning
                      ? "bg-emerald-100 text-emerald-800"
                      : session.status === "Completed"
                        ? "bg-blue-100 text-blue-800"
                        : "bg-gray-100 text-gray-800";

                    return (
                      <tr
                        key={idx}
                        className="hover:bg-gray-50 transition-colors"
                      >
                        <td className="px-4 py-2.5">
                          <span className="font-bold text-indigo-900 block">
                            {username}
                          </span>
                          <span
                            className="text-[11px] font-mono text-gray-400 truncate max-w-xs block"
                            title={session.pod}
                          >
                            {session.pod}
                          </span>
                          {session.startedAt && (
                            <span className="text-[10px] text-gray-500 block">
                              Started:{" "}
                              {new Date(session.startedAt).toLocaleString([], {
                                dateStyle: "short",
                                timeStyle: "short"
                              })}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${statusBg}`}
                          >
                            {session.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-gray-700">
                          <div>CPU: {cpuText}</div>
                          <div>
                            RAM: {memText}
                            {gpuText}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-gray-700">
                          <div>
                            {(session.cpu_usage_cores || 0).toFixed(2)} cores
                          </div>
                          <div>
                            {formatBytes(session.memory_usage_bytes || 0)}
                          </div>
                        </td>
                        <td
                          className="px-4 py-2.5 text-gray-600 font-mono text-[11px] max-w-xs truncate"
                          title={session.image_version || "default"}
                        >
                          {session.image_version || "default"}
                        </td>
                        <td className="px-4 py-2.5 font-medium">
                          {session.uptime_seconds > 0 ? (
                            <div>
                              <span
                                className={
                                  isRunning
                                    ? "text-emerald-700 font-semibold"
                                    : "text-gray-700 font-medium"
                                }
                              >
                                {formatUptime(session.uptime_seconds)}
                              </span>
                              <span
                                className={`text-[10px] block ${
                                  isRunning
                                    ? "text-emerald-600"
                                    : "text-gray-500"
                                }`}
                              >
                                {isRunning ? "Active Now" : "Total Duration"}
                              </span>
                            </div>
                          ) : (
                            <span className="text-gray-400">Terminated</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-gray-400 py-6 text-center">
              No interactive user notebook sessions recorded in the{" "}
              {timeRange === "30d" ? "past 30 days" : "last 24 hours"}.
            </p>
          )}
        </div>
      }
    >
      {jupyterPoints.length === 0 ? (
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
        <div className="h-44 w-full pt-1">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={jupyterPoints}
              margin={{ top: 5, right: 30, left: 10, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="time" tick={{ fontSize: 11 }} />
              <YAxis
                allowDecimals={metricMode !== "sessions"}
                tick={{ fontSize: 11 }}
                width={35}
                unit={
                  metricMode === "mem" ? "G" : metricMode === "cpu" ? "c" : ""
                }
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload || !payload.length) return null;
                  const pt = payload[0]?.payload;
                  const cpuUsageText =
                    pt.cpuUsage && pt.cpuUsage > 0
                      ? `${pt.cpuUsage.toFixed(2)} cores`
                      : "0.00 cores";
                  const cpuLimitText =
                    pt.cpuLimit && pt.cpuLimit > 0
                      ? `${pt.cpuLimit.toFixed(1)} cores`
                      : "N/A";
                  const memUsageText =
                    pt.memUsageGb && pt.memUsageGb > 0
                      ? `${pt.memUsageGb.toFixed(2)} GB`
                      : "0.00 GB";
                  const memLimitText =
                    pt.memLimitGb && pt.memLimitGb > 0
                      ? `${pt.memLimitGb.toFixed(1)} GB`
                      : "N/A";
                  return (
                    <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-lg text-xs space-y-1">
                      <p className="font-bold text-gray-900 border-b border-gray-100 pb-1">
                        {label} ({pt.date})
                      </p>
                      <div className="flex justify-between space-x-3 text-indigo-700">
                        <span>Active Sessions:</span>
                        <span className="font-bold">{pt.sessions}</span>
                      </div>
                      <div className="flex justify-between space-x-3 text-blue-700">
                        <span>CPU (Usage / Limit):</span>
                        <span className="font-bold">
                          {cpuUsageText} / {cpuLimitText}
                        </span>
                      </div>
                      <div className="flex justify-between space-x-3 text-purple-700">
                        <span>RAM (Usage / Limit):</span>
                        <span className="font-bold">
                          {memUsageText} / {memLimitText}
                        </span>
                      </div>
                      {pt.gpus > 0 && (
                        <div className="flex justify-between space-x-3 text-emerald-700">
                          <span>GPUs:</span>
                          <span className="font-bold">{pt.gpus} GPU</span>
                        </div>
                      )}
                      <div className="flex justify-between space-x-3 text-gray-500 pt-1 border-t border-gray-100">
                        <span>Active Users:</span>
                        <span className="font-bold">{pt.usersCount}</span>
                      </div>
                    </div>
                  );
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
              {metricMode === "sessions" && (
                <Bar
                  dataKey="sessions"
                  name="Sessions"
                  fill="#6366f1"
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
