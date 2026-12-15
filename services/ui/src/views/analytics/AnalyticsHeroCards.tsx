import React from "react";
import {
  ChartBarIcon,
  GlobeAltIcon,
  CircleStackIcon,
  TagIcon
} from "@heroicons/react/24/outline";

export interface AnalyticsHeroCardsProps {
  totalRequests: number;
  stacRequests: number;
  activeServicesCount: number;
  topResourceTarget: string;
  topResourceRequests: number;
  bucketName?: string | null;
  hasColdStorage: boolean;
}

export const AnalyticsHeroCards: React.FC<AnalyticsHeroCardsProps> = ({
  totalRequests,
  stacRequests,
  activeServicesCount,
  topResourceTarget,
  topResourceRequests,
  bucketName,
  hasColdStorage
}) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {/* Card 1: Total Activity */}
      <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-xs">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              30-Day Workspace Traffic
            </p>
            <h3 className="text-2xl font-bold text-gray-900 mt-1">
              {totalRequests.toLocaleString()}
            </h3>
            <p className="text-xs text-gray-500 mt-1">
              {stacRequests.toLocaleString()} STAC queries
            </p>
          </div>
          <div className="p-3 bg-blue-50 text-[#004170] rounded-lg">
            <ChartBarIcon className="h-6 w-6" />
          </div>
        </div>
      </div>

      {/* Card 2: Active Applications */}
      <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-xs">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Active Applications
            </p>
            <h3 className="text-2xl font-bold text-gray-900 mt-1">
              {activeServicesCount} Active
            </h3>
            <p className="text-xs text-gray-500 mt-1">
              across eoAPI, files &amp; web
            </p>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-lg">
            <GlobeAltIcon className="h-6 w-6" />
          </div>
        </div>
      </div>

      {/* Card 3: Top Resource Target */}
      <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-xs">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Top Resource Target
            </p>
            <h3
              className="text-2xl font-bold text-gray-900 mt-1 truncate max-w-[170px]"
              title={topResourceTarget}
            >
              {topResourceTarget}
            </h3>
            <p className="text-xs text-gray-500 mt-1">
              {topResourceRequests.toLocaleString()} requests
            </p>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-lg">
            <TagIcon className="h-6 w-6" />
          </div>
        </div>
      </div>

      {/* Card 4: Cold Parquet Storage */}
      <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-xs">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Cold Storage Archive
            </p>
            <h3 className="text-2xl font-bold text-gray-900 mt-1">
              {hasColdStorage ? "30-Day Parquet Active" : "Local Telemetry"}
            </h3>
            <p
              className="text-xs text-gray-500 mt-1 truncate max-w-[170px]"
              title={
                bucketName
                  ? `s3://${bucketName}/telemetry/`
                  : "S3 archiver not configured"
              }
            >
              {bucketName ? `s3://${bucketName}` : "30-day Parquet partition"}
            </p>
          </div>
          <div className="p-3 bg-purple-50 text-purple-600 rounded-lg">
            <CircleStackIcon className="h-6 w-6" />
          </div>
        </div>
      </div>
    </div>
  );
};

export default AnalyticsHeroCards;
