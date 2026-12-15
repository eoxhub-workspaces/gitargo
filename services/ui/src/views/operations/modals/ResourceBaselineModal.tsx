import React from "react";
import Modal from "../../../components/Modal";
import { OperationMetricItem, ResourceSpikeItem } from "../../../utils/api";
import { formatBytes, simplifyPodName } from "../../../utils/formatters";

export interface ResourceBaselineModalProps {
  isOpen: boolean;
  onClose: () => void;
  cpuUsageCores: number;
  memoryUsageBytes: number;
  hasSpikes: boolean;
  resourceSpikes: ResourceSpikeItem[];
  items: OperationMetricItem[];
}

export const ResourceBaselineModal: React.FC<ResourceBaselineModalProps> = ({
  isOpen,
  onClose,
  cpuUsageCores,
  memoryUsageBytes,
  hasSpikes,
  resourceSpikes,
  items
}) => {
  if (!isOpen) return null;

  return (
    <Modal title="Resource Utilization & Baseline" onHide={onClose}>
      <div className="p-4 max-h-[75vh] overflow-y-auto space-y-4">
        <div className="text-xs text-gray-500">
          Live workload CPU cores and RAM working set footprint compared to
          historical daily averages.
        </div>

        {hasSpikes && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-800">
            <span className="font-bold">Anomalous Spike Detected:</span>
            <ul className="list-disc ml-5 mt-1">
              {resourceSpikes.map((s, idx) => (
                <li key={idx}>{s.message}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid grid-cols-2 gap-4">
          <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
            <p className="text-xs text-gray-500 font-semibold uppercase">
              Total CPU Usage
            </p>
            <h4 className="text-xl font-bold text-gray-900 mt-1">
              {cpuUsageCores.toFixed(2)} Cores
            </h4>
          </div>
          <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
            <p className="text-xs text-gray-500 font-semibold uppercase">
              Total Memory Usage
            </p>
            <h4 className="text-xl font-bold text-gray-900 mt-1">
              {formatBytes(memoryUsageBytes)}
            </h4>
          </div>
        </div>

        <div className="overflow-x-auto pt-2">
          <table className="min-w-full divide-y divide-gray-200 text-xs">
            <thead className="bg-gray-50 font-semibold text-gray-600 uppercase">
              <tr>
                <th className="px-3 py-2 text-left">Pod</th>
                <th className="px-3 py-2 text-left">CPU Cores</th>
                <th className="px-3 py-2 text-left">RAM Usage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              {items.map((item, idx) => (
                <tr key={idx} className="hover:bg-gray-50">
                  <td className="px-3 py-2 font-medium text-gray-800">
                    <div>{simplifyPodName(item.pod)}</div>
                    {/eoapi-(?:ro|rw)-/i.test(item.pod) && (
                      <div className="text-[10px] text-gray-400 font-mono">
                        {item.pod.includes("-ro-")
                          ? "read-only instance"
                          : "read-write instance"}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-gray-600">
                    {item.cpu_usage_cores.toFixed(2)}
                  </td>
                  <td className="px-3 py-2 text-gray-600">
                    {formatBytes(item.memory_usage_bytes)}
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

export default ResourceBaselineModal;
