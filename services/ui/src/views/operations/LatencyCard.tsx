import React from "react";
import { ClockIcon } from "@heroicons/react/24/outline";
import {
  LineChart,
  Line,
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

export interface LatencyCardProps {
  timeRange: "24h" | "30d";
  onTimeRangeChange: (r: "24h" | "30d") => void;
  latencyPoints: any[];
  activeLatencyServices: string[];
  hasAnyRecordedLatency: boolean;
  avgPeriodLatency: number;
}

export const LatencyCard: React.FC<LatencyCardProps> = ({
  timeRange,
  onTimeRangeChange,
  latencyPoints,
  activeLatencyServices,
  hasAnyRecordedLatency,
  avgPeriodLatency
}) => {
  const latencyMetrics = [
    {
      id: "latency",
      label: "Avg Duration",
      value: `${avgPeriodLatency.toFixed(1)} ms`,
      sublabel: timeRange === "30d" ? "30d average" : "24h average"
    }
  ];

  return (
    <MetricChartCard
      title="Traefik Ingress Latency & Response Times"
      subtitle="Average response duration per route (services and workflows)"
      badge={
        hasAnyRecordedLatency
          ? { text: "Routes Active", variant: "info" }
          : { text: "No Live Ingress Traffic", variant: "neutral" }
      }
      iconColor="#0284c7"
      icon={<ClockIcon className="h-5 w-5" />}
      hasRangeToggle
      timeRange={timeRange}
      onTimeRangeChange={onTimeRangeChange}
      metrics={latencyMetrics}
      activeMetric="latency"
      bottomContent={
        activeLatencyServices.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mr-1">
              Active Services:
            </span>
            {activeLatencyServices.slice(0, 8).map((s, idx) => (
              <span
                key={s}
                className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-blue-50 text-blue-800 border border-blue-200"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: POD_COLORS[idx % POD_COLORS.length]
                  }}
                />
                <span className="truncate max-w-[140px]" title={s}>
                  {simplifyPodName(s)}
                </span>
              </span>
            ))}
          </div>
        )
      }
    >
      <div className="h-60 w-full">
        {!hasAnyRecordedLatency ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-4">
            <span className="text-sm font-medium text-gray-500">
              No ingress HTTP route traffic recorded across the{" "}
              {timeRange === "30d" ? "past 30 days" : "last 24 hours"}
            </span>
            <span className="text-xs text-gray-400 mt-1">
              Metrics will appear automatically when routes receive requests
            </span>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={latencyPoints}
              margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="time" tick={{ fontSize: 10 }} />
              <YAxis unit="ms" tick={{ fontSize: 10 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line
                type="monotone"
                dataKey="avgLatency"
                name="Cluster Avg (ms)"
                stroke="#004170"
                strokeWidth={2}
                dot={false}
              />
              {activeLatencyServices.map((svc, index) => (
                <Line
                  key={svc}
                  type="monotone"
                  dataKey={svc}
                  name={simplifyPodName(svc)}
                  stroke={POD_COLORS[index % POD_COLORS.length]}
                  strokeWidth={1.5}
                  strokeDasharray="4 2"
                  dot={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </MetricChartCard>
  );
};

export default LatencyCard;
