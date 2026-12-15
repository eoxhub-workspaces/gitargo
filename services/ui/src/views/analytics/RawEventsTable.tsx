import React from "react";
import { TagIcon, CircleStackIcon } from "@heroicons/react/24/outline";
import { AnalyticsMetricItem } from "../../utils/api";

export interface RawEventsTableProps {
  items: AnalyticsMetricItem[];
  selectedApp: string;
  onSelectedAppChange: (app: string) => void;
  appColors: Record<string, string>;
  coldStorage?: {
    enabled: boolean;
    bucket: string | null;
  };
}

export const RawEventsTable: React.FC<RawEventsTableProps> = ({
  items,
  selectedApp,
  onSelectedAppChange,
  appColors,
  coldStorage
}) => {
  const filteredItems =
    selectedApp === "all"
      ? items
      : items.filter((i) => i.app_type === selectedApp);

  return (
    <div className="space-y-6">
      {/* Detailed Telemetry Items Table */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-200 flex justify-between items-center">
          <div>
            <h3 className="text-base font-bold text-gray-900">
              Application Access Events
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Extracted telemetry records across all workspace endpoints (
              {items.length} total events)
            </p>
          </div>
          <select
            value={selectedApp}
            onChange={(e) => onSelectedAppChange(e.target.value)}
            className="text-xs border border-gray-300 rounded-md px-2.5 py-1.5 bg-white text-gray-800 shadow-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="all">All Applications</option>
            <option value="eoapi-stac">eoAPI STAC</option>
            <option value="eoapi-titiler">TiTiler</option>
            <option value="eoapi-tipg">TiPg</option>
            <option value="workspace-ui">S3 File Browser</option>
            <option value="matomo-spa">Matomo SPA</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          {filteredItems.length > 0 ? (
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50 text-gray-600 font-semibold text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 text-left">Application</th>
                  <th className="px-4 py-3 text-left">Target / Resource</th>
                  <th className="px-4 py-3 text-left">Action / Method</th>
                  <th className="px-4 py-3 text-left">Requests</th>
                  <th className="px-4 py-3 text-left">Event Category</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {filteredItems.map((item, idx) => (
                  <tr
                    key={`${item.app_type}-${item.endpoint}-${idx}`}
                    className="hover:bg-gray-50 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <span
                        className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold text-white"
                        style={{
                          backgroundColor:
                            appColors[item.app_type] || appColors.default
                        }}
                      >
                        {item.app_type}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-800">
                      {item.event_name && item.event_name !== item.app_type
                        ? item.event_name
                        : item.endpoint}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-700 font-medium">
                      {item.method} ({item.event_action})
                    </td>
                    <td className="px-4 py-3 text-xs font-bold text-gray-900">
                      {(item.request_count || 0).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500 flex items-center pt-4">
                      <TagIcon className="h-3.5 w-3.5 mr-1 text-gray-400" />
                      {item.event_category}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-8 text-center text-xs text-gray-400">
              No access records recorded for{" "}
              {selectedApp === "all" ? "this workspace" : selectedApp}.
            </div>
          )}
        </div>
      </div>

      {/* Long-Term Cold Parquet Storage Info */}
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center space-x-3">
          <CircleStackIcon className="h-8 w-8 text-[#004170] flex-shrink-0" />
          <div>
            <div className="flex items-center space-x-2">
              <h4 className="text-sm font-bold text-gray-900">
                Cold Parquet Storage
              </h4>
              {coldStorage?.enabled ? (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-green-100 text-green-800">
                  Active (Bucket: {coldStorage.bucket})
                </span>
              ) : (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                  Unconfigured (Hot Telemetry Only)
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              {coldStorage?.enabled
                ? "Extracted telemetry is archived into cold Parquet files organized by Hive partition. Grafana Parquet datasource can query this directly."
                : "No S3 bucket configured in environment variables. Hot telemetry is fully available; cold storage Parquet saving is disabled."}
            </p>
          </div>
        </div>
        <span className="text-xs font-mono bg-white border border-gray-300 px-3 py-1.5 rounded text-gray-600 shadow-xs">
          {coldStorage?.enabled
            ? `s3://${coldStorage.bucket}/telemetry/analytics/`
            : "S3_BUCKET / BUCKET_NAME not set"}
        </span>
      </div>
    </div>
  );
};

export default RawEventsTable;
