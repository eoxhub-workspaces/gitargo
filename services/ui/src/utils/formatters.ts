/**
 * Formats a byte number into a human-readable string (MB or GB).
 */
export const formatBytes = (bytes: number): string => {
  if (!bytes || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
};

/**
 * Formats uptime in seconds to human-readable string (e.g. 5d 12h, 3h 15m, 45m, 30s).
 */
export const formatUptime = (seconds: number): string => {
  if (!seconds || seconds <= 0) return "0s";
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
};

/**
 * Strips common Kubernetes replica/hash suffixes for concise UI display.
 */
export const simplifyPodName = (podName: string): string => {
  if (!podName) return "";
  const s = podName
    .replace(/-[a-z0-9]{8,10}-[a-z0-9]{4,6}$/, "")
    .replace(/-[a-z0-9]{4,6}$/, "");
  return s || podName;
};

/**
 * Parses Kubernetes resource memory strings (e.g., '10.8G', '512Mi', '2Gi') into raw bytes.
 */
export const parseResourceMemory = (memStr?: string | null): number => {
  if (!memStr) return 0;
  const str = memStr.trim();
  const num = parseFloat(str);
  if (isNaN(num)) return 0;
  if (str.endsWith("Gi") || str.endsWith("G")) return num * 1024 * 1024 * 1024;
  if (str.endsWith("Mi") || str.endsWith("M")) return num * 1024 * 1024;
  if (str.endsWith("Ki") || str.endsWith("K")) return num * 1024;
  return num;
};

/**
 * Formats a resource memory value (e.g., '10.8G', '512Mi', '2Gi') into a clean short display string.
 */
export const formatResourceMemory = (val?: string | number | null): string => {
  if (!val || val === "unlimited" || val === "0")
    return val ? String(val) : "unlimited";
  const num = parseFloat(String(val));
  if (isNaN(num)) return String(val);
  const s = String(val).toLowerCase();
  if (s.endsWith("gi") || s.endsWith("g")) return `${num}G`;
  if (s.endsWith("mi") || s.endsWith("m")) {
    return num >= 1024 ? `${(num / 1024).toFixed(1)}G` : `${num}M`;
  }
  return `${num}`;
};
