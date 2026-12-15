import React, { useState } from "react";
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

  const workflowMetrics = [
    {
      id: "all",
      label: "Total Pipeline Runs",
      value: workflows.total.toString(),
      sublabel: timeRange === "30d" ? "30d executions" : "24h executions",
      color: "#004170"
    },
    {
      id: "running",
      label: "Running Now",
      value: workflows.running.toString(),
      sublabel: "active pipelines",
      color: "#0284c7"
    },
    {
      id: "succeeded",
      label: "Succeeded",
      value: workflows.succeeded.toString(),
      sublabel: "completed successfully",
      color: "#10b981"
    },
    {
      id: "failed",
      label: "Failed",
      value: workflows.failed.toString(),
      sublabel: "workflow errors",
      color: "#ef4444"
    },
    {
      id: "cpu",
      label: "Cumulative CPU Time",
      value: formatUptime(workflows.totalCpuDurationSeconds || 0),
      sublabel: "core compute duration",
      color: "#0284c7"
    },
    {
      id: "mem",
      label: "Cumulative RAM Time",
      value: formatBytes(workflows.totalMemoryDurationBytes || 0),
      sublabel: "working set duration",
      color: "#8b5cf6"
    }
  ];

  return (
    <MetricChartCard
      title="Argo Workflows Execution & Resource Runtimes"
      subtitle="Batch workflow and processing pipeline executions, lifecycle status, and cumulative CPU/RAM runtimes"
      badge={
        workflows.running > 0
          ? { text: `${workflows.running} Executing`, variant: "info" }
          : workflows.failed > 0
            ? {
                text: `${workflows.failed} Failed Workflows`,
                variant: "warning"
              }
            : { text: `${workflows.total} Processed`, variant: "success" }
      }
      iconColor="#0284c7"
      icon={<PlayIcon className="h-5 w-5" />}
      hasRangeToggle
      timeRange={timeRange}
      onTimeRangeChange={onTimeRangeChange}
      metrics={workflowMetrics}
      activeMetric={activeMetric}
      onSelectMetric={(id) => setActiveMetric(id as any)}
      bottomContent={
        workflows.items &&
        workflows.items.length > 0 && (
          <div className="space-y-2 pt-1">
            <span className="text-xs font-bold text-gray-700 uppercase tracking-wider">
              Recent Workflow Executions
            </span>
            <div className="overflow-x-auto max-h-56 overflow-y-auto">
              <table className="min-w-full text-xs">
                <thead className="text-[11px] text-gray-500 border-b border-gray-100 bg-gray-50">
                  <tr>
                    <th className="py-1 px-2 text-left">Workflow Execution</th>
                    <th className="py-1 px-2 text-left">Phase</th>
                    <th className="py-1 px-2 text-left">Duration</th>
                    <th className="py-1 px-2 text-left">Started At</th>
                    <th className="py-1 px-2 text-left">Finished At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-mono">
                  {workflows.items.slice(0, 15).map((wf, idx) => (
                    <tr key={idx} className="hover:bg-gray-50">
                      <td className="py-1.5 px-2 font-semibold text-gray-900 truncate max-w-xs">
                        {wf.name}
                      </td>
                      <td className="py-1.5 px-2 font-sans">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            wf.phase === "Succeeded"
                              ? "bg-emerald-100 text-emerald-800"
                              : wf.phase === "Running"
                                ? "bg-blue-100 text-blue-800 animate-pulse"
                                : wf.phase === "Failed"
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-gray-100 text-gray-700"
                          }`}
                        >
                          {wf.phase}
                        </span>
                      </td>
                      <td className="py-1.5 px-2 text-gray-600">
                        {wf.duration || "N/A"}
                      </td>
                      <td className="py-1.5 px-2 text-gray-500 text-[11px]">
                        {wf.startedAt || "-"}
                      </td>
                      <td className="py-1.5 px-2 text-gray-500 text-[11px]">
                        {wf.finishedAt || "-"}
                      </td>
                    </tr>
                  ))}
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
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip />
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
