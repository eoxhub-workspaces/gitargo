import React from "react";
import Modal from "../Modal";
import {
  ExclamationTriangleIcon,
  TrashIcon
} from "@heroicons/react/24/outline";

export interface ClearHistoricModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  loading: boolean;
  bucketName?: string | null;
  type: "analytics" | "operations";
}

export const ClearHistoricModal: React.FC<ClearHistoricModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  loading,
  bucketName,
  type
}) => {
  if (!isOpen) return null;

  const title =
    type === "analytics"
      ? "Confirm Historic Analytics Deletion"
      : "Confirm Historic Telemetry Deletion";

  const s3Path =
    type === "analytics"
      ? `s3://${bucketName || "bucket"}/telemetry/analytics/`
      : `s3://${bucketName || "bucket"}/telemetry/`;

  return (
    <Modal title={title} onHide={() => !loading && onClose()}>
      <div className="p-5 space-y-4">
        <div className="flex items-start space-x-3">
          <div className="p-2.5 bg-rose-100 rounded-full flex-shrink-0 text-rose-600">
            <ExclamationTriangleIcon className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h4 className="text-base font-semibold text-gray-900">
              Are you sure you want to delete historical{" "}
              {type === "analytics" ? "analytics" : "telemetry"} on S3?
            </h4>
            <p className="text-sm text-gray-500">
              This action will permanently remove all archived Parquet partition
              files under{" "}
              <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded font-mono text-gray-800">
                {s3Path}
              </code>
              .
            </p>
            <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-800">
              <span className="font-semibold">Recreation Notice:</span> After
              deletion, the archiver will automatically re-extract fresh daily
              partitions for the last 30 days, replacing stale or prefilled
              historical states with live data.
            </div>
          </div>
        </div>

        <div className="flex justify-end space-x-3 pt-4 border-t border-gray-200">
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className="inline-flex items-center px-4 py-2 text-xs font-medium text-white bg-rose-600 border border-transparent rounded-md hover:bg-rose-700 disabled:opacity-50 transition-colors shadow-sm"
          >
            {loading ? (
              <>
                <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin mr-2" />
                Deleting &amp; Re-syncing...
              </>
            ) : (
              <>
                <TrashIcon className="h-4 w-4 mr-1.5" />
                Yes, Delete &amp; Re-sync
              </>
            )}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default ClearHistoricModal;
