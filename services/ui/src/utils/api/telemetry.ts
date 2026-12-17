import { api } from "./client";
import {
  OperationsTelemetryResponse,
  AnalyticsTelemetryResponse,
  OperationsReportResponse,
  AnalyticsReportResponse,
  ClearColdStorageResponse,
  CatalogCollectionsResponse
} from "./types";

/**
 * Fetches real-time and aggregated operations telemetry.
 */
export const getOperationsTelemetry = async (
  namespace?: string,
  range = "24h"
): Promise<OperationsTelemetryResponse> => {
  const response = await api.get<OperationsTelemetryResponse>(
    "/telemetry/operations",
    {
      params: { namespace, range }
    }
  );
  return response.data;
};

/**
 * Fetches application usage and analytics telemetry.
 */
export const getAnalyticsTelemetry = async (
  namespace?: string,
  range = "24h"
): Promise<AnalyticsTelemetryResponse> => {
  const response = await api.get<AnalyticsTelemetryResponse>(
    "/telemetry/analytics",
    {
      params: { namespace, range }
    }
  );
  return response.data;
};

/**
 * Manually triggers the Parquet archiver backfill.
 */
export const triggerTelemetryArchiver = async (
  backfillDays = 30,
  force = false
): Promise<{
  success: boolean;
  operationsArchived: number;
  analyticsArchived: number;
}> => {
  const response = await api.post("/telemetry/archiver/trigger", {
    backfillDays,
    force
  });
  return response.data;
};

/**
 * Clears historical cold Parquet telemetry in S3 and optionally triggers clean re-archiving.
 */
export const clearHistoricTelemetry = async (
  rearchive = true,
  backfillDays = 30,
  type = "all"
): Promise<ClearColdStorageResponse> => {
  const response = await api.post<ClearColdStorageResponse>(
    "/telemetry/cold-storage/clear",
    {
      rearchive,
      backfillDays,
      type
    }
  );
  return response.data;
};

/**
 * Fetches quarterly operations and reliability report in Markdown.
 */
export const getOperationsQuarterlyReport = async (
  namespace?: string,
  quarter?: string
): Promise<OperationsReportResponse> => {
  const response = await api.get<OperationsReportResponse>(
    "/telemetry/operations/report",
    {
      params: { namespace, quarter, format: "json" }
    }
  );
  return response.data;
};

/**
 * Fetches quarterly analytics and service access report in Markdown.
 */
export const getAnalyticsQuarterlyReport = async (
  namespace?: string,
  quarter?: string
): Promise<AnalyticsReportResponse> => {
  const response = await api.get<AnalyticsReportResponse>(
    "/telemetry/analytics/report",
    {
      params: { namespace, quarter, format: "json" }
    }
  );
  return response.data;
};

/**
 * Fetches STAC Catalog Collections from pgstac DB and optional external catalog.
 */
export const getCatalogCollections = async (
  namespace?: string,
  catalogUrl?: string
): Promise<CatalogCollectionsResponse> => {
  const response = await api.get<CatalogCollectionsResponse>(
    "/telemetry/analytics/collections",
    {
      params: { namespace, catalogUrl }
    }
  );
  return response.data;
};
