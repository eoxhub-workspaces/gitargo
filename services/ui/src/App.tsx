import React, { useEffect, useState } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";

import CodeProject from "./components/CodeProject";
import ListView from "./views/ListView";
import ExecutionsView from "./views/ExecutionsView";
import ResourcesView from "./views/ResourcesView";
import ApplicationsView from "./views/ApplicationsView";
import { ApplicationPackagesView } from "./views/ApplicationPackagesView";
import { OperationsView } from "./views/OperationsView";
import { AnalyticsView } from "./views/AnalyticsView";
import MainLayout from "./components/MainLayout";

import { lightTheme } from "./utils/theme";
import { ThemeProvider } from "@mui/material";
import { getConfig, AppConfig } from "./utils/api";

import "./index.css";

// Global handler to swallow monaco-yaml schema/worker RPC errors that trigger
// full-screen overlays, without crashing the application.
window.addEventListener("unhandledrejection", (event) => {
  if (
    event.reason &&
    event.reason.message &&
    (event.reason.message.includes("resetSchema") ||
      event.reason.message.includes("TextModel got disposed") ||
      event.reason.message.includes("Missing requestHandler or method:"))
  ) {
    event.preventDefault();
  }
});

window.addEventListener("error", (event) => {
  if (
    event.message &&
    (event.message.includes("resetSchema") ||
      event.message.includes("TextModel got disposed") ||
      event.message.includes("Missing requestHandler or method:"))
  ) {
    event.preventDefault();
  }
});

const DisabledModuleView: React.FC<{ message?: string }> = ({ message }) => (
  <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center">
    <div className="bg-amber-50 dark:bg-amber-950/40 p-4 rounded-full border border-amber-200 dark:border-amber-800/60 mb-4">
      <ExclamationTriangleIcon className="w-8 h-8 text-amber-600 dark:text-amber-400" />
    </div>
    <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100 mb-2">
      Module Disabled
    </h2>
    <p className="text-sm text-gray-500 dark:text-gray-400 max-w-md">
      {message ||
        "Access to this management module is currently disabled for this environment."}
    </p>
  </div>
);

export default function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);

  const setViewHeight = () => {
    const vh = window.innerHeight * 0.01;
    document.documentElement.style.setProperty("--vh", `${vh}px`);
  };

  useEffect(() => {
    setViewHeight();
    window.addEventListener("resize", setViewHeight);
    getConfig()
      .then((cfg) => setConfig(cfg))
      .catch(() => {});

    return () => {
      window.removeEventListener("resize", setViewHeight);
    };
  }, []);

  const deploymentBase = (
    window.BASE_PATH || window.location.pathname
  ).toLowerCase();

  // Detect dedicated deployment targets (e.g., gitargo-dev-applications or gitargo-dev-packages)
  const isApplicationsDeployment =
    deploymentBase.includes("-applications") ||
    deploymentBase.includes("gitargo-applications");

  const isPackagesDeployment =
    deploymentBase.includes("-packages") ||
    deploymentBase.includes("gitargo-packages");

  const isOperationsDeployment =
    deploymentBase.includes("-operations") ||
    deploymentBase.includes("gitargo-operations");

  const isAnalyticsDeployment =
    deploymentBase.includes("-analytics") ||
    deploymentBase.includes("gitargo-analytics");

  const enableApplications =
    config?.enableApplications ?? isApplicationsDeployment;
  const enableOgcPackages = config?.enableOgcPackages ?? isPackagesDeployment;
  const enableWorkflows =
    config?.enableWorkflows ??
    (!isApplicationsDeployment &&
      !isPackagesDeployment &&
      !isOperationsDeployment &&
      !isAnalyticsDeployment);
  const enableOperations =
    config !== null
      ? (config.enableOperations ?? config.features?.operations ?? false)
      : isOperationsDeployment;
  const enableAnalytics =
    config !== null
      ? (config.enableAnalytics ?? config.features?.analytics ?? false)
      : isAnalyticsDeployment;

  const renderHomeView = () => {
    if (isOperationsDeployment) {
      return enableOperations ? (
        <OperationsView />
      ) : (
        <DisabledModuleView message="Operations Dashboard is disabled or you are not authorized to view it." />
      );
    }
    if (isAnalyticsDeployment) {
      return enableAnalytics ? (
        <AnalyticsView />
      ) : (
        <DisabledModuleView message="Analytics Dashboard is disabled or you are not authorized to view it." />
      );
    }
    if (isApplicationsDeployment) {
      return <ApplicationsView />;
    }
    if (isPackagesDeployment) {
      return <ApplicationPackagesView />;
    }
    if (enableWorkflows) {
      return <ListView />;
    }
    if (enableApplications) {
      return <ApplicationsView />;
    }
    if (enableOgcPackages) {
      return <ApplicationPackagesView />;
    }
    if (enableOperations) {
      return <OperationsView />;
    }
    if (enableAnalytics) {
      return <AnalyticsView />;
    }
    return (
      <DisabledModuleView message="No management modules are currently enabled or authorized for your account." />
    );
  };

  return (
    <ThemeProvider theme={lightTheme}>
      <Toaster />
      <MainLayout>
        <Routes>
          <Route path="/" element={renderHomeView()} />
          <Route
            path="/executions"
            element={
              enableWorkflows ? (
                <ExecutionsView />
              ) : (
                <DisabledModuleView message="Workflow Management is currently disabled." />
              )
            }
          />
          <Route
            path="/executions/:name"
            element={
              enableWorkflows ? (
                <ExecutionsView />
              ) : (
                <DisabledModuleView message="Workflow Management is currently disabled." />
              )
            }
          />
          <Route
            path="/packages"
            element={
              enableOgcPackages ? (
                <ApplicationPackagesView />
              ) : (
                <DisabledModuleView message="OGC Application Package Management is currently disabled." />
              )
            }
          />
          <Route
            path="/resources"
            element={
              enableWorkflows ? (
                <ResourcesView />
              ) : (
                <DisabledModuleView message="Workflow Management is currently disabled." />
              )
            }
          />
          <Route
            path="/applications"
            element={
              enableApplications ? (
                <ApplicationsView />
              ) : (
                <DisabledModuleView message="Applications Management is currently disabled." />
              )
            }
          />
          <Route
            path="/operations"
            element={
              enableOperations ? (
                <OperationsView />
              ) : (
                <DisabledModuleView message="Operations Dashboard is disabled or you are not authorized to view it." />
              )
            }
          />
          <Route
            path="/analytics"
            element={
              enableAnalytics ? (
                <AnalyticsView />
              ) : (
                <DisabledModuleView message="Analytics Dashboard is disabled or you are not authorized to view it." />
              )
            }
          />
          <Route
            path="/new"
            element={
              enableWorkflows ? (
                <CodeProject />
              ) : (
                <DisabledModuleView message="Workflow Management is currently disabled." />
              )
            }
          />
          <Route
            path="/edit/:filename"
            element={
              enableWorkflows ? (
                <CodeProject />
              ) : (
                <DisabledModuleView message="Workflow Management is currently disabled." />
              )
            }
          />
          <Route path="/workflows" element={<Navigate to="/" replace />} />
          {/* Fallback legacy routes */}
          <Route path="/new/*" element={<Navigate to="/new" replace />} />
          <Route path="/edit/*" element={<Navigate to="/" replace />} />
        </Routes>
      </MainLayout>
    </ThemeProvider>
  );
}
