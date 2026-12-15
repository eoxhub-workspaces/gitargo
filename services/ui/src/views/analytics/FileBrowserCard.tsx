import React, { useState } from "react";
import { FolderIcon } from "@heroicons/react/24/outline";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer
} from "recharts";
import MetricChartCard from "../../components/MetricChartCard";

export interface FileBrowserCardProps {
  isFileBrowserActive: boolean;
  timeRange: "24h" | "30d";
  onTimeRangeChange: (r: "24h" | "30d") => void;
  totalPresignedAll: number;
  displayDownloads: number;
  displayUniqueFiles: number;
  fileBrowserItems: any[];
  totalPresignedToday: number;
  fileBrowserPoints: any[];
  topPresignedFiles: Array<{ key: string; count: number }>;
}

export const FileBrowserCard: React.FC<FileBrowserCardProps> = ({
  isFileBrowserActive,
  timeRange,
  onTimeRangeChange,
  totalPresignedAll,
  displayDownloads,
  displayUniqueFiles,
  fileBrowserItems,
  totalPresignedToday,
  fileBrowserPoints,
  topPresignedFiles
}) => {
  const [activeMetric, setActiveMetric] = useState<"downloads" | "files">(
    "downloads"
  );

  if (!isFileBrowserActive) {
    return (
      <div className="border border-dashed border-gray-200 bg-white rounded-xl p-4 flex items-center justify-between shadow-2xs">
        <div className="flex items-center space-x-2.5">
          <div className="p-1.5 bg-gray-100 rounded-lg text-gray-400">
            <FolderIcon className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-gray-900">
              S3 File Browser &amp; Public Downloads (workspace-ui)
            </h3>
            <p className="text-xs text-gray-400 mt-0.5">
              No presigned file access events logged by the workspace-ui
              container in this namespace.
            </p>
          </div>
        </div>
        <span className="text-xs px-2.5 py-1 rounded bg-gray-100 text-gray-500 font-medium">
          Idle / No Shares
        </span>
      </div>
    );
  }

  return (
    <MetricChartCard
      title="S3 File Browser & Public Downloads (workspace-ui)"
      subtitle="Tracking public file downloads and presigned URL accesses for bucket files"
      iconColor="#f97316"
      icon={<FolderIcon className="h-4 w-4" />}
      badge={{
        text: isFileBrowserActive ? "Active Sharing" : "Idle / No Shares",
        variant: isFileBrowserActive ? "success" : "neutral"
      }}
      summaryCount={totalPresignedAll.toLocaleString()}
      summaryLabel="downloads"
      hasRangeToggle
      timeRange={timeRange}
      onTimeRangeChange={onTimeRangeChange}
      metrics={[
        {
          id: "downloads",
          label: "Downloads",
          value: displayDownloads.toLocaleString(),
          color: "#ea580c"
        },
        {
          id: "files",
          label: "Unique Files",
          value: displayUniqueFiles.toLocaleString(),
          color: "#6366f1"
        }
      ]}
      activeMetric={activeMetric}
      onSelectMetric={(m) => setActiveMetric(m as any)}
      borderClassName="border-orange-200"
      bottomContent={
        <div className="bg-white p-3.5 rounded-lg border border-gray-200 shadow-2xs space-y-2 pt-1">
          <div className="flex justify-between items-center border-b border-gray-100 pb-1.5">
            <div className="flex items-center space-x-2">
              <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">
                Most Accessed Public Files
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
              {topPresignedFiles.length} files
            </span>
          </div>
          <div className="overflow-x-auto max-h-48 overflow-y-auto">
            {topPresignedFiles.length > 0 ? (
              <table className="min-w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-100 text-gray-500 text-[11px]">
                    <th className="py-1 text-left">S3 Key / File Path</th>
                    <th className="py-1 text-right">Downloads</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {topPresignedFiles.map((f, idx) => (
                    <tr key={idx} className="hover:bg-gray-50">
                      <td
                        className="py-1.5 pr-2 font-mono text-gray-800 truncate max-w-[200px]"
                        title={f.key}
                      >
                        {f.key}
                      </td>
                      <td className="py-1.5 pl-2 text-right font-bold text-orange-600">
                        {f.count.toLocaleString()} downloads
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-xs text-gray-400 py-6 text-center">
                No public files accessed in the{" "}
                {timeRange === "30d" ? "past 30 days" : "last 24 hours"}.
              </p>
            )}
          </div>
        </div>
      }
    >
      <div className="h-44 w-full pt-1">
        {activeMetric === "downloads" ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={
                timeRange === "24h"
                  ? fileBrowserItems.length > 0
                    ? fileBrowserItems.map((i) => ({
                        time:
                          i.event_name || i.endpoint.split("/").pop() || "file",
                        downloads: i.request_count || 0
                      }))
                    : [{ time: "today", downloads: totalPresignedToday }]
                  : fileBrowserPoints
              }
              margin={{ top: 5, right: 20, left: 0, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="time" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={35} />
              <Tooltip />
              <Bar
                dataKey="downloads"
                name="Presigned Downloads"
                fill="#f97316"
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={topPresignedFiles.slice(0, 10).map((f) => ({
                name: f.key.split("/").pop() || f.key,
                count: f.count
              }))}
              margin={{ top: 5, right: 20, left: 0, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={35} />
              <Tooltip />
              <Bar
                dataKey="count"
                name="Accesses"
                fill="#6366f1"
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </MetricChartCard>
  );
};

export default FileBrowserCard;
