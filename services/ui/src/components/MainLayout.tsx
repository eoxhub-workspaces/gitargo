import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ClipboardDocumentListIcon,
  PlayIcon,
  ChartBarIcon,
  ServerStackIcon,
  ChartPieIcon
} from "@heroicons/react/24/outline";
import { getConfig, AppConfig } from "../utils/api";

const MainLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [version, setVersion] = useState<string | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const location = useLocation();

  const isExecutions = location.pathname.startsWith("/executions");
  const isResources = location.pathname.startsWith("/resources");
  const isPackages = location.pathname.startsWith("/packages");
  const isApplications = location.pathname.startsWith("/applications");
  const isOperations = location.pathname.startsWith("/operations");
  const isAnalytics = location.pathname.startsWith("/analytics");

  const isApplicationsDeployment =
    window.BASE_PATH?.includes("gitargo-applications") ||
    window.location.pathname.includes("gitargo-applications") ||
    window.location.pathname.includes("-applications");

  const isPackagesDeployment =
    window.BASE_PATH?.includes("gitargo-packages") ||
    window.location.pathname.includes("gitargo-packages") ||
    window.location.pathname.includes("-packages");

  const enableApplications =
    config?.enableApplications ?? isApplicationsDeployment;
  const enableOgcPackages = config?.enableOgcPackages ?? isPackagesDeployment;
  const enableWorkflows =
    config?.enableWorkflows ??
    (!isApplicationsDeployment && !isPackagesDeployment);
  const enableOperations = config?.enableOperations ?? config?.features?.operations ?? false;
  const enableAnalytics = config?.enableAnalytics ?? config?.features?.analytics ?? false;

  // Hide top header when in standalone deployment or when navigating standalone views
  const hideHeader =
    isApplications ||
    isPackages ||
    isApplicationsDeployment ||
    isPackagesDeployment ||
    (!enableWorkflows && !enableOgcPackages && !enableApplications && !enableOperations && !enableAnalytics);

  useEffect(() => {
    getConfig()
      .then((cfg) => {
        setConfig(cfg);
        if (cfg?.version) setVersion(cfg.version);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="flex flex-col h-screen overflow-hidden relative">
      {!hideHeader && (
        <nav className="bg-white border-b border-gray-200 flex-shrink-0">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex justify-between h-16">
              <div className="flex">
                <div className="hidden sm:-my-px sm:flex sm:space-x-8">
                  {enableWorkflows && (
                    <Link
                      to="/"
                      className={`${
                        !isExecutions &&
                        !isResources &&
                        !isPackages &&
                        !isApplications
                          ? "border-[#004170] text-gray-900"
                          : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700"
                      } inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium transition-all`}
                    >
                      <ClipboardDocumentListIcon className="h-5 w-5 mr-2" />
                      Workflow Definitions
                    </Link>
                  )}
                  {enableWorkflows && (
                    <Link
                      to="/executions"
                      className={`${
                        isExecutions
                          ? "border-[#004170] text-gray-900"
                          : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700"
                      } inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium transition-all`}
                    >
                      <PlayIcon className="h-5 w-5 mr-2" />
                      Workflow Executions
                    </Link>
                  )}
                  {enableWorkflows && (
                    <Link
                      to="/resources"
                      className={`${
                        isResources
                          ? "border-[#004170] text-gray-900"
                          : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700"
                      } inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium transition-all`}
                    >
                      <ChartBarIcon className="h-5 w-5 mr-2" />
                      Resources Dashboard
                    </Link>
                  )}
                  {enableOperations && (
                    <Link
                      to="/operations"
                      className={`${
                        isOperations
                          ? "border-[#004170] text-gray-900"
                          : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700"
                      } inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium transition-all`}
                    >
                      <ServerStackIcon className="h-5 w-5 mr-2" />
                      Operations
                    </Link>
                  )}
                  {enableAnalytics && (
                    <Link
                      to="/analytics"
                      className={`${
                        isAnalytics
                          ? "border-[#004170] text-gray-900"
                          : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700"
                      } inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium transition-all`}
                    >
                      <ChartPieIcon className="h-5 w-5 mr-2" />
                      Analytics
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </div>
        </nav>
      )}
      <div className="flex-1 min-h-0 bg-gray-50 flex flex-col overflow-hidden">
        {children}
      </div>
      {version && (
        <div className="fixed bottom-1 right-2 text-[10px] font-mono text-gray-400 opacity-60 hover:opacity-100 transition-opacity select-none pointer-events-none z-50">
          v{version}
        </div>
      )}
    </div>
  );
};

export default MainLayout;
