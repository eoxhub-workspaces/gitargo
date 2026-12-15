import React from "react";
import Modal from "../../../components/Modal";
import { OperationMetricItem } from "../../../utils/api";
import {
  formatBytes,
  formatUptime,
  simplifyPodName
} from "../../../utils/formatters";

export interface WorkloadFleetModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: OperationMetricItem[];
}

export const WorkloadFleetModal: React.FC<WorkloadFleetModalProps> = ({
  isOpen,
  onClose,
  items
}) => {
  if (!isOpen) return null;

  const runningCount = items.filter((i) => i.status === "Running").length;
  const readyCount = items.filter((i) => i.is_ready !== false).length;

  return (
    <Modal title="Workload Fleet Inventory & Health" onHide={onClose}>
      <div className="p-4 max-h-[75vh] overflow-y-auto space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3 bg-blue-50 border border-blue-200 rounded-md">
            <p className="text-xs text-blue-700 font-semibold uppercase">
              Total Fleet Size
            </p>
            <p className="text-xl font-bold text-[#004170] mt-1">
              {items.length} Containers
            </p>
          </div>
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md">
            <p className="text-xs text-emerald-700 font-semibold uppercase">
              Running &amp; Operational
            </p>
            <p className="text-xl font-bold text-emerald-900 mt-1">
              {runningCount} Pods
            </p>
          </div>
          <div className="p-3 bg-purple-50 border border-purple-200 rounded-md">
            <p className="text-xs text-purple-700 font-semibold uppercase">
              Readiness Probes
            </p>
            <p className="text-xl font-bold text-purple-900 mt-1">
              {readyCount} Ready
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead className="bg-gray-50 text-gray-600 font-semibold text-xs uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3 text-left">Pod</th>
                <th className="px-4 py-3 text-left">Container</th>
                <th className="px-4 py-3 text-left">Image Version</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-left">Readiness</th>
                <th className="px-4 py-3 text-left">External Egress</th>
                <th className="px-4 py-3 text-left">Uptime</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              {items.map((item, idx) => (
                <tr
                  key={`fleet-${item.pod}-${item.container}-${idx}`}
                  className="hover:bg-gray-50 transition-colors"
                >
                  <td className="px-4 py-3 font-medium text-gray-900">
                    <div className="truncate max-w-[200px]" title={item.pod}>
                      {simplifyPodName(item.pod)}
                    </div>
                    {/eoapi-(?:ro|rw)-/i.test(item.pod) && (
                      <div className="text-[10px] text-gray-400 font-mono">
                        {item.pod.includes("-ro-")
                          ? "read-only instance"
                          : "read-write instance"}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-600 font-mono text-xs">
                    {item.container}
                  </td>
                  <td
                    className="px-4 py-3 text-xs text-gray-500 font-mono max-w-[180px] truncate"
                    title={item.image_version || "default"}
                  >
                    {item.image_version || "default"}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        item.status === "Running"
                          ? "bg-emerald-100 text-emerald-800"
                          : item.status === "Succeeded" ||
                              item.status === "Completed"
                            ? "bg-blue-100 text-blue-800"
                            : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {item.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {item.is_ready !== false ? (
                      <span className="text-emerald-700 font-semibold">
                        Ready (1/1)
                      </span>
                    ) : (
                      <span className="text-amber-700 font-semibold">
                        Not Ready (0/1)
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-gray-600">
                    {item.egress_bytes && item.egress_bytes > 0 ? (
                      <span className="font-semibold text-blue-700">
                        {formatBytes(item.egress_bytes)}
                      </span>
                    ) : (
                      <span className="text-gray-400">0 MB</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500 font-mono">
                    {formatUptime(item.uptime_seconds)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
};

export default WorkloadFleetModal;
