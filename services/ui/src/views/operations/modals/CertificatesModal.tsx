import React from "react";
import Modal from "../../../components/Modal";
import { CertificateHealthItem } from "../../../utils/api";

export interface CertificatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  certificates: CertificateHealthItem[];
}

export const CertificatesModal: React.FC<CertificatesModalProps> = ({
  isOpen,
  onClose,
  certificates
}) => {
  if (!isOpen) return null;

  return (
    <Modal title="Ingress SSL/TLS Certificates Health" onHide={onClose}>
      <div className="p-4 max-h-[75vh] overflow-y-auto">
        <div className="mb-4 text-xs text-gray-500">
          Monitoring expiration dates for all {certificates.length} Ingress TLS
          certificates in this namespace.
        </div>
        {certificates.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50 text-gray-600 font-semibold text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 text-left">Secret Name</th>
                  <th className="px-4 py-3 text-left">Domain / Subject</th>
                  <th className="px-4 py-3 text-left">Valid Until</th>
                  <th className="px-4 py-3 text-left">Days Remaining</th>
                  <th className="px-4 py-3 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {certificates.map((cert) => (
                  <tr
                    key={cert.name}
                    className="hover:bg-gray-50 transition-colors"
                  >
                    <td className="px-4 py-3 font-medium text-gray-900 font-mono text-xs">
                      {cert.name}
                    </td>
                    <td
                      className="px-4 py-3 text-xs text-gray-600 truncate max-w-[280px]"
                      title={cert.subject}
                    >
                      {cert.subject || "Domain TLS"}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600">
                      {new Date(cert.validTo).toLocaleDateString(undefined, {
                        year: "numeric",
                        month: "short",
                        day: "numeric"
                      })}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold">
                      <span
                        className={
                          cert.isExpired
                            ? "text-rose-600"
                            : cert.isExpiringSoon
                              ? "text-amber-600"
                              : "text-emerald-700"
                        }
                      >
                        {cert.daysRemaining <= 0
                          ? "Expired"
                          : `${cert.daysRemaining} days`}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {cert.isExpired ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800">
                          Expired
                        </span>
                      ) : cert.isExpiringSoon ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                          Expiring Soon (&lt;14d)
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                          Valid &amp; Secure
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-xs text-gray-500 py-6 text-center">
            No Ingress TLS secret objects found in this namespace.
          </div>
        )}
      </div>
    </Modal>
  );
};

export default CertificatesModal;
