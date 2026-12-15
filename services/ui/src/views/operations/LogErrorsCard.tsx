import React, { useState } from "react";
import { ExclamationCircleIcon } from "@heroicons/react/24/outline";
import {
  AreaChart,
  Area,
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
import { simplifyPodName } from "../../utils/formatters";

const POD_COLORS = [
  "#004170",
  "#0284c7",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#f97316",
  "#06b6d4",
  "#64748b",
  "#84cc16"
];

export interface LogErrorsCardProps {
  timeRange: "24h" | "30d";
  onTimeRangeChange: (r: "24h" | "30d") => void;
  logPoints: any[];
  activeLogPods: string[];
  displayedTotalErrors: number;
}

export const LogErrorsCard: React.FC<LogErrorsCardProps> = ({
  timeRange,
  onTimeRangeChange,
  logPoints,
  activeLogPods,
  displayedTotalErrors
}) => {
  const [activeMetric, setActiveMetric] = useState<"errors" | "rate">("errors");
  const hasErrors = displayedTotalErrors > 0;

  const errorMetrics = [
    {
      id: "errors",
      label: "Total Errors",
      value: displayedTotalErrors.toLocaleString(),
      sublabel: timeRange === "30d" ? "30d log errors" : "24h log errors"
    },
    {
      id: "rate",
      label: "Avg Rate",
      value: `${(timeRange === "30d" ? displayedTotalErrors / 43200 : displayedTotalErrors / 1440).toFixed(2)}/min`,
      sublabel: "surges/min"
    }
  ];

  return (
    <MetricChartCard
      title="Pod Log Errors & Anomaly Surges"
      subtitle="Real-time error spike tracking from Loki log streams and 30-day Parquet aggregates"
      badge={
        hasErrors
          ? { text: `${displayedTotalErrors} Log Errors`, variant: "danger" }
          : { text: "No Errors", variant: "success" }
      }
      iconColor="#ef4444"
      icon={<ExclamationCircleIcon className="h-5 w-5" />}
      hasRangeToggle
      timeRange={timeRange}
      onTimeRangeChange={onTimeRangeChange}
      metrics={errorMetrics}
      activeMetric={activeMetric}
      onSelectMetric={(id) => setActiveMetric(id as "errors" | "rate")}
    >
      <div className="h-60 w-full">
        {!hasErrors ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-4">
            <span className="text-sm font-medium text-gray-500">
              No pod error logs recorded across the{" "}
              {timeRange === "30d" ? "past 30 days" : "last 24 hours"}
            </span>
            <span className="text-xs text-gray-400 mt-1">
              Loki regex pattern filter returned zero matches
            </span>
          </div>
        ) : timeRange === "24h" ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={logPoints}
              margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="time" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {activeLogPods.map((pod, index) => (
                <Area
                  key={pod}
                  type="monotone"
                  dataKey={pod}
                  name={pod === "totalErrors" ? "Errors" : simplifyPodName(pod)}
                  stackId="1"
                  stroke={POD_COLORS[index % POD_COLORS.length]}
                  fill={POD_COLORS[index % POD_COLORS.length]}
                  fillOpacity={0.6}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={logPoints}
              margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="time" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {activeLogPods.map((pod, index) => (
                <Bar
                  key={pod}
                  dataKey={pod}
                  name={pod === "totalErrors" ? "Errors" : simplifyPodName(pod)}
                  stackId="1"
                  fill={POD_COLORS[index % POD_COLORS.length]}
                  radius={[2, 2, 0, 0]}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </MetricChartCard>
  );
};

export default LogErrorsCard;
