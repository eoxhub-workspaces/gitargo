import React from "react";
import Modal from "../../../components/Modal";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer
} from "recharts";

export interface StacMutationPoint {
  time: string;
  timestamp?: number;
  searches: number;
  creates: number;
  updates: number;
  deletes: number;
  totalMutations: number;
}

export interface StacEvolutionModalProps {
  isOpen: boolean;
  onClose: () => void;
  stacMutationPoints: StacMutationPoint[];
}

export const StacEvolutionModal: React.FC<StacEvolutionModalProps> = ({
  isOpen,
  onClose,
  stacMutationPoints
}) => {
  if (!isOpen) return null;

  const totalSearches = stacMutationPoints.reduce(
    (acc, p) => acc + (p.searches || 0),
    0
  );
  const totalCreates = stacMutationPoints.reduce(
    (acc, p) => acc + (p.creates || 0),
    0
  );
  const totalUpdates = stacMutationPoints.reduce(
    (acc, p) => acc + (p.updates || 0),
    0
  );
  const totalDeletes = stacMutationPoints.reduce(
    (acc, p) => acc + (p.deletes || 0),
    0
  );

  return (
    <Modal
      title="STAC Catalog Mutations &amp; Searches (30-Day Evolution)"
      onHide={onClose}
    >
      <div className="p-5 max-h-[80vh] overflow-y-auto space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 bg-blue-50 border border-blue-200 rounded-md">
            <span className="text-xs text-blue-700 font-semibold block">
              Total Searches
            </span>
            <p className="text-xl font-bold text-[#004170] mt-1">
              {totalSearches.toLocaleString()}
            </p>
          </div>
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md">
            <span className="text-xs text-emerald-700 font-semibold block">
              New Collections (POST)
            </span>
            <p className="text-xl font-bold text-emerald-800 mt-1">
              {totalCreates.toLocaleString()}
            </p>
          </div>
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-md">
            <span className="text-xs text-amber-700 font-semibold block">
              Updates (PUT/PATCH)
            </span>
            <p className="text-xl font-bold text-amber-800 mt-1">
              {totalUpdates.toLocaleString()}
            </p>
          </div>
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-md">
            <span className="text-xs text-rose-700 font-semibold block">
              Deletions (DELETE)
            </span>
            <p className="text-xl font-bold text-rose-800 mt-1">
              {totalDeletes.toLocaleString()}
            </p>
          </div>
        </div>

        {/* 30-Day Mutations Chart */}
        <div className="bg-gray-50 p-4 border border-gray-200 rounded-lg">
          <h4 className="text-xs font-semibold text-gray-700 uppercase mb-3">
            Daily Operations Timeline (Cold Storage)
          </h4>
          {stacMutationPoints.length > 0 ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={stacMutationPoints}
                  margin={{ top: 10, right: 30, left: 10, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11 }}
                    width={35}
                  />
                  <Tooltip />
                  <Bar
                    dataKey="searches"
                    name="Searches"
                    fill="#004170"
                    stackId="stac"
                  />
                  <Bar
                    dataKey="creates"
                    name="Creates (POST)"
                    fill="#10b981"
                    stackId="stac"
                  />
                  <Bar
                    dataKey="updates"
                    name="Updates (PUT)"
                    fill="#f59e0b"
                    stackId="stac"
                  />
                  <Bar
                    dataKey="deletes"
                    name="Deletes (DELETE)"
                    fill="#e11d48"
                    stackId="stac"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-xs text-gray-500 text-center py-8">
              No historical mutations or search records found in cold storage
              partitions.
            </p>
          )}
        </div>

        {/* History Table */}
        <div className="space-y-2">
          <div className="overflow-x-auto max-h-48 overflow-y-auto">
            <table className="min-w-full text-xs">
              <thead className="text-[11px] text-gray-500 border-b border-gray-200 bg-gray-50">
                <tr>
                  <th className="py-1.5 px-3 text-left">Date / Partition</th>
                  <th className="py-1.5 px-3 text-right">Searches</th>
                  <th className="py-1.5 px-3 text-right">POST (Create)</th>
                  <th className="py-1.5 px-3 text-right">PUT (Update)</th>
                  <th className="py-1.5 px-3 text-right">DELETE (Drop)</th>
                  <th className="py-1.5 px-3 text-right font-bold">
                    Total Activity
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 font-mono">
                {stacMutationPoints.map((pt, idx) => (
                  <tr key={idx} className="hover:bg-gray-50">
                    <td className="py-1 px-3 text-gray-800 font-sans">
                      {pt.time}
                    </td>
                    <td className="py-1 px-3 text-right text-blue-700">
                      {(pt.searches || 0).toLocaleString()}
                    </td>
                    <td className="py-1 px-3 text-right text-emerald-700">
                      {(pt.creates || 0).toLocaleString()}
                    </td>
                    <td className="py-1 px-3 text-right text-amber-700">
                      {(pt.updates || 0).toLocaleString()}
                    </td>
                    <td className="py-1 px-3 text-right text-rose-700">
                      {(pt.deletes || 0).toLocaleString()}
                    </td>
                    <td className="py-1 px-3 text-right font-bold text-gray-900">
                      {(
                        (pt.searches || 0) +
                        (pt.creates || 0) +
                        (pt.updates || 0) +
                        (pt.deletes || 0)
                      ).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default StacEvolutionModal;
