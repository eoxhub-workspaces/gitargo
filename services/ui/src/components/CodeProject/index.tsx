import { useState, useEffect, useMemo } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import toast from "react-hot-toast";
import { formatK8sError } from "../../utils";
import {
  validateK8sYaml,
  stripNullCreationTimestamps
} from "../../utils/k8sValidation";
import {
  CloudArrowUpIcon,
  ClockIcon,
  PlayIcon,
  ServerStackIcon,
  Cog8ToothIcon
} from "@heroicons/react/20/solid";
import YAML from "yaml";

import * as api from "../../utils/api";
import { useTitle } from "../../hooks";
import Header from "../global/Header";
import CodeEditor from "../CodeEditor";
import { DiffEditor } from "@monaco-editor/react";
import { SubmitWorkflowModal } from "../modals/SubmitWorkflowModal";
import {
  ResourcePlacementForm,
  IResourcePlacementState
} from "../global/ResourcePlacementForm";
import {
  translateKubespawnerOverride,
  matchProfileForTemplate,
  isProfileAllowedForWorkspace
} from "../../utils/forms";
import { useDarkMode } from "../global/DarkModeSwitch/userDarkMode";

export const extractAvailableTemplates = (parsed: any): string[] => {
  if (!parsed) return [];
  const isCron = parsed.kind === "CronWorkflow";
  const spec = isCron ? parsed.spec?.workflowSpec : parsed.spec;
  if (!spec || !Array.isArray(spec.templates)) return [];

  return spec.templates
    .filter((t: any) => t && (t.container || t.script))
    .map((t: any) => t.name)
    .filter(Boolean);
};

export const extractResourcesAndScheduling = (
  parsed: any,
  configProfiles: Record<string, any> = {}
): IResourcePlacementState => {
  if (!parsed) {
    return {
      workspaceIdentifier: "",
      templateProfiles: {}
    };
  }

  const isCron = parsed.kind === "CronWorkflow";
  const spec = isCron ? parsed.spec?.workflowSpec : parsed.spec;

  const wsId =
    parsed.metadata?.namespace ||
    spec?.serviceAccountName ||
    spec?.serviceAccount ||
    "";

  const templateProfiles: Record<string, string> = {};

  if (spec && Array.isArray(spec.templates)) {
    spec.templates.forEach((template: any) => {
      if (template && (template.container || template.script)) {
        templateProfiles[template.name] = matchProfileForTemplate(
          template,
          configProfiles
        );
      }
    });
  }

  return {
    workspaceIdentifier: wsId,
    templateProfiles
  };
};

export const injectResourcesAndScheduling = (
  parsed: any,
  state: IResourcePlacementState,
  configProfiles: Record<string, any> = {}
) => {
  if (!parsed) return parsed;
  const isCron = parsed.kind === "CronWorkflow";

  if (!parsed.metadata) parsed.metadata = {};
  if (state.workspaceIdentifier) {
    parsed.metadata.namespace = state.workspaceIdentifier;
  } else {
    delete parsed.metadata.namespace;
  }

  if (!parsed.spec) parsed.spec = {};
  if (isCron && !parsed.spec.workflowSpec) {
    parsed.spec.workflowSpec = {};
  }
  const spec = isCron ? parsed.spec.workflowSpec : parsed.spec;

  if (state.workspaceIdentifier) {
    spec.serviceAccountName = state.workspaceIdentifier;
    delete spec.serviceAccount;
  } else {
    delete spec.serviceAccountName;
    delete spec.serviceAccount;
  }

  if (spec.templates && Array.isArray(spec.templates)) {
    spec.templates.forEach((template: any) => {
      if (!template || (!template.container && !template.script)) return;

      const profileKey = state.templateProfiles[template.name];
      const profile = profileKey ? configProfiles[profileKey] : null;

      if (profile) {
        const override = profile.kubespawner_override || profile;
        const translated = translateKubespawnerOverride(override);

        const containerKey = template.container
          ? "container"
          : template.script
            ? "script"
            : "container";
        if (!template[containerKey]) template[containerKey] = {};
        const target = template[containerKey];

        if (
          translated.resources &&
          Object.keys(translated.resources).length > 0
        ) {
          target.resources = translated.resources;
        } else {
          delete target.resources;
        }

        if (translated.tolerations && translated.tolerations.length > 0) {
          template.tolerations = translated.tolerations;
        } else {
          delete template.tolerations;
        }

        if (
          translated.nodeSelector &&
          Object.keys(translated.nodeSelector).length > 0
        ) {
          template.nodeSelector = translated.nodeSelector;
        } else {
          delete template.nodeSelector;
        }

        if (
          translated.affinity &&
          Object.keys(translated.affinity).length > 0
        ) {
          template.affinity = translated.affinity;
        } else {
          delete template.affinity;
        }
      }
    });
  }

  return parsed;
};

export default function CodeProject() {
  const { filename } = useParams<{ filename?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [isDark] = useDarkMode();
  const queryParams = new URLSearchParams(location.search);
  const initialName = queryParams.get("name") || undefined;
  const initialKind = queryParams.get("kind") || "WorkflowTemplate";
  const initialProfile = queryParams.get("profile") || "";
  const initialEphemeral = queryParams.get("ephemeral") === "true";
  const initialEphemeralSize = queryParams.get("ephemeralSize") || "2Gi";

  const [currentFilename, setCurrentFilename] = useState(
    filename || initialName
  );
  const [yamlContent, setYamlContent] = useState<string>("");
  const [originalYaml, setOriginalYaml] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [config, setConfig] = useState<api.AppConfig | null>(null);
  const [executions, setExecutions] = useState<api.WorkflowExecution[]>([]);
  const [history, setHistory] = useState<api.CommitHistory[]>([]);
  const [activePanel, setActivePanel] = useState<"runs" | "history" | null>(
    filename ? "runs" : null
  );
  const [showWarningModal, setShowWarningModal] = useState(false);
  const [ignoreWarningsChecked, setIgnoreWarningsChecked] = useState(false);
  const [executingWorkflow, setExecutingWorkflow] = useState<any | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [diffState, setDiffState] = useState<{
    commitId: string;
    shortId: string;
    title: string;
    content: string;
  } | null>(null);

  const handleViewDiff = async (
    commitId: string,
    shortId: string,
    title: string
  ) => {
    if (!filename) return;
    try {
      const wf = await api.getWorkflow(decodeURIComponent(filename), commitId);
      setDiffState({
        commitId,
        shortId,
        title,
        content: wf.content || ""
      });
    } catch (err: any) {
      toast.error(
        "Failed to fetch commit content: " + (err.message || "Unknown error")
      );
    }
  };

  const handleRestoreState = async (commitId: string, shortId: string) => {
    if (!filename) return;
    try {
      const wf = await api.getWorkflow(decodeURIComponent(filename), commitId);
      if (wf.content !== undefined) {
        setYamlContent(wf.content);
        toast.success(`Restored editor state from commit ${shortId}`);
        if (diffState) setDiffState(null);
      }
    } catch (err: any) {
      toast.error(
        "Failed to restore version state: " + (err.message || "Unknown error")
      );
    }
  };
  const [schedulingState, setSchedulingState] =
    useState<IResourcePlacementState>({
      workspaceIdentifier: "",
      templateProfiles: {}
    });

  useEffect(() => {
    try {
      if (yamlContent) {
        const parsed = YAML.parse(yamlContent);
        const extracted = extractResourcesAndScheduling(
          parsed,
          config?.profiles || {}
        );
        setSchedulingState(extracted);
      }
    } catch {
      // Ignore parse errors during active editing
    }
  }, [yamlContent, config]);

  const checkHasWarnings = (parsed: any) => {
    if (!parsed) return false;
    const isCron = parsed.kind === "CronWorkflow";
    const spec = isCron ? parsed.spec?.workflowSpec : parsed.spec;
    const defaultWorkspace = config?.defaults?.namespace || "default";

    // 1. Workspace identifier missing or mismatched on namespace OR serviceAccountName
    const namespace = parsed.metadata?.namespace || "";
    const serviceAccount =
      spec?.serviceAccountName || spec?.serviceAccount || "";

    if (!namespace || namespace !== defaultWorkspace) {
      return true;
    }
    if (!serviceAccount || serviceAccount !== defaultWorkspace) {
      return true;
    }

    // 2. Profile mismatch on any container template
    if (spec && Array.isArray(spec.templates)) {
      const profiles = config?.profiles || {};
      for (const template of spec.templates) {
        if (template && (template.container || template.script)) {
          const matched = matchProfileForTemplate(template, profiles);
          if (!matched) {
            return true;
          }
        }
      }
    }

    return false;
  };

  const handleReviewClick = () => {
    try {
      const parsed = YAML.parse(yamlContent);
      const extracted = extractResourcesAndScheduling(
        parsed,
        config?.profiles || {}
      );
      setSchedulingState(extracted);
    } catch (e) {
      console.warn("Failed to parse latest YAML on review click", e);
    }
    setShowWarningModal(false);
    setShowSettingsModal(true); // Open the settings panel!
  };

  const handleOpenSettingsClick = () => {
    try {
      const parsed = YAML.parse(yamlContent);
      const extracted = extractResourcesAndScheduling(
        parsed,
        config?.profiles || {}
      );
      setSchedulingState(extracted);
    } catch (e: any) {
      toast.error(
        "Please resolve any YAML syntax errors before opening settings: " +
          e.message
      );
      return;
    }
    setShowSettingsModal(true);
  };

  const handleSaveAnywayClick = () => {
    let finalContent = yamlContent;
    if (ignoreWarningsChecked) {
      try {
        const parsed = YAML.parse(yamlContent);
        if (!parsed.metadata) parsed.metadata = {};
        if (!parsed.metadata.annotations) parsed.metadata.annotations = {};
        parsed.metadata.annotations["gitargo.eox.at/ignore-warnings"] = "true";
        finalContent = YAML.stringify(parsed);
        setYamlContent(finalContent);
      } catch (e) {
        console.error("Failed to add ignore warnings annotation", e);
      }
    }
    setShowWarningModal(false);
    executeSave(finalContent, runAfterSaveAction);
  };

  useTitle([currentFilename || "New workflow", "Code Mode"].join(" | "));

  const isNewWorkflow = !filename && !!initialName;

  const fetchExecutions = async () => {
    if (!filename) return;
    try {
      const data = await api.getExecutions();
      const logicalName = decodeURIComponent(filename)
        .split("/")
        .pop()
        ?.replace(/\.ya?ml$/i, "");

      const filtered = data.filter((exe) => {
        const tplLabel =
          exe.metadata.labels?.["workflows.argoproj.io/workflow-template"];
        const cronLabel =
          exe.metadata.labels?.["workflows.argoproj.io/cron-workflow"];
        const exeName = exe.metadata.name;

        return (
          tplLabel === logicalName ||
          tplLabel?.endsWith(`-${logicalName}`) ||
          cronLabel === logicalName ||
          cronLabel?.endsWith(`-${logicalName}`) ||
          exeName.startsWith(`${logicalName}-`) ||
          exeName.includes(`-${logicalName}-`)
        );
      });

      // Sort newest first
      filtered.sort(
        (a, b) =>
          new Date(b.metadata.creationTimestamp).getTime() -
          new Date(a.metadata.creationTimestamp).getTime()
      );

      setExecutions(filtered);
    } catch (err: any) {
      console.error("Failed to fetch executions:", err);
    }
  };

  const fetchHistory = async () => {
    if (!filename) return;
    try {
      const data = await api.getWorkflowHistory(decodeURIComponent(filename));
      setHistory(data || []);
    } catch (err: any) {
      console.error("Failed to fetch history:", err);
    }
  };

  useEffect(() => {
    fetchExecutions();
    fetchHistory();
    const interval = setInterval(fetchExecutions, 10000);
    return () => clearInterval(interval);
  }, [filename]);

  useEffect(() => {
    const init = async () => {
      try {
        const appConfig = await api.getConfig();
        setConfig(appConfig);

        if (filename) {
          const wf = await api.getWorkflow(decodeURIComponent(filename));
          const content = wf.content || "";
          setYamlContent(content);
          setOriginalYaml(content);
        } else if (initialName) {
          let logicalInitialName = initialName.replace(/\.ya?ml$/i, "");
          const isCron = initialKind === "CronWorkflow";

          // Auto-prepend username prefix in multi-tenant mode if not present
          let cleanUsername = appConfig.username || "";
          if (!cleanUsername) {
            try {
              const userObj = JSON.parse(
                sessionStorage.getItem("user") || "{}"
              );
              cleanUsername = userObj.username || userObj.sub || "";
            } catch {
              // ignore session storage parse error
            }
          }

          if (
            appConfig.multiTenantMode &&
            cleanUsername &&
            !logicalInitialName.startsWith(`${cleanUsername}-`)
          ) {
            logicalInitialName = `${cleanUsername}-${logicalInitialName}`;
          }
          setCurrentFilename(`${logicalInitialName}.yaml`);

          const defaultWs = appConfig.defaults?.namespace || "default";

          const skeleton: any = {
            apiVersion: "argoproj.io/v1alpha1",
            kind: initialKind,
            metadata: {
              name: logicalInitialName,
              namespace: defaultWs
            },
            spec: isCron
              ? {
                  schedules: ["@daily"],
                  workflowSpec: {
                    entrypoint: "execute",
                    serviceAccountName: defaultWs,
                    templates: []
                  }
                }
              : {
                  entrypoint: "execute",
                  serviceAccountName: defaultWs,
                  templates: []
                }
          };

          const spec = isCron ? skeleton.spec.workflowSpec : skeleton.spec;

          // Fetch selected or first allowed profile
          const allowedProfiles = Object.entries(
            appConfig.profiles || {}
          ).filter(([key, prof]) =>
            isProfileAllowedForWorkspace(key, prof, defaultWs)
          );
          const firstAllowedKey =
            allowedProfiles.length > 0 ? allowedProfiles[0][0] : "";
          const activeProfileKey = initialProfile || firstAllowedKey;
          const selectedProfileData =
            appConfig.profiles?.[activeProfileKey] || null;

          const mainTemplate: any = {
            name: "execute",
            container: {
              image: "alpine:latest",
              command: ["sh", "-c"],
              args: ["echo Hello World"]
            }
          };

          if (selectedProfileData) {
            const override =
              selectedProfileData.kubespawner_override || selectedProfileData;
            const translated = translateKubespawnerOverride(override);

            if (
              translated.resources &&
              Object.keys(translated.resources).length > 0
            ) {
              mainTemplate.container.resources = translated.resources;
            }
            if (translated.tolerations && translated.tolerations.length > 0) {
              mainTemplate.tolerations = translated.tolerations;
            }
            if (
              translated.nodeSelector &&
              Object.keys(translated.nodeSelector).length > 0
            ) {
              mainTemplate.nodeSelector = translated.nodeSelector;
            }
            if (
              translated.affinity &&
              Object.keys(translated.affinity).length > 0
            ) {
              mainTemplate.affinity = translated.affinity;
            }
          }

          // Inject Ephemeral Volume Claim template
          if (initialEphemeral && appConfig.ephemeralVolume) {
            const vol = appConfig.ephemeralVolume;
            mainTemplate.container.volumeMounts = [
              {
                name: vol.name,
                mountPath: vol.mountPath
              }
            ];

            spec.volumeClaimTemplates = [
              {
                metadata: {
                  name: vol.name
                },
                spec: {
                  accessModes: ["ReadWriteOnce"],
                  ...(vol.storageClassName
                    ? { storageClassName: vol.storageClassName }
                    : {}),
                  resources: {
                    requests: {
                      storage: initialEphemeralSize || vol.storage
                    }
                  }
                }
              }
            ];
          }

          spec.templates = [mainTemplate];

          const baseYaml = YAML.stringify(skeleton);
          setYamlContent(baseYaml);
          setOriginalYaml(baseYaml);
        }
      } catch (err: any) {
        const msg =
          err.response?.data?.message ||
          err.message ||
          "Failed to load workflow or configuration";
        toast.error(msg, { duration: 6000 });
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    init();
  }, [
    filename,
    initialKind,
    initialName,
    initialProfile,
    initialEphemeral,
    initialEphemeralSize
  ]);

  const [runAfterSaveAction, setRunAfterSaveAction] = useState(false);

  const hasChanges = isNewWorkflow || yamlContent !== originalYaml;

  const availableTemplates = useMemo(() => {
    try {
      const parsed = YAML.parse(yamlContent);
      return extractAvailableTemplates(parsed);
    } catch {
      return [];
    }
  }, [yamlContent]);

  const handleSaveSettings = () => {
    try {
      const parsed = YAML.parse(yamlContent);
      const updated = injectResourcesAndScheduling(
        parsed,
        schedulingState,
        config?.profiles || {}
      );
      setYamlContent(YAML.stringify(updated));
      setShowSettingsModal(false);
      toast.success("Workspace and container profiles updated!");
    } catch (e: any) {
      toast.error("Failed to parse and update YAML: " + e.message);
    }
  };

  const handleSaveAndRunClick = () => {
    handleSaveClick(true);
  };

  const handleRunOnlyClick = async () => {
    try {
      let parsed = YAML.parse(yamlContent);

      // If it's a CronWorkflow, we must extract the workflowSpec to run it immediately
      if (parsed.kind === "CronWorkflow") {
        parsed = {
          apiVersion: parsed.apiVersion || "argoproj.io/v1alpha1",
          kind: "Workflow",
          metadata: {
            generateName: (parsed.metadata.name || "cron") + "-",
            namespace: parsed.metadata.namespace,
            labels: {
              ...parsed.metadata.labels,
              "workflows.argoproj.io/cron-workflow": parsed.metadata.name,
              "workflows.argoproj.io/workflow-template": parsed.metadata.name
            }
          },
          spec: parsed.spec?.workflowSpec || {}
        };
      }

      const params = parsed?.spec?.arguments?.parameters || [];
      if (params.length > 0) {
        setExecutingWorkflow(parsed);
      } else {
        await finalizeSubmission(parsed);
      }
    } catch (err: any) {
      toast.error(`Execution failed: ${err.message || "Unknown error"}`);
    }
  };

  const handleSaveClick = async (runAfterSave = false) => {
    const name = currentFilename;
    if (!name) {
      toast.error("Filename is required.");
      return;
    }

    const sanitizedYaml = stripNullCreationTimestamps(yamlContent);
    if (sanitizedYaml !== yamlContent) {
      setYamlContent(sanitizedYaml);
    }

    try {
      validateK8sYaml(sanitizedYaml);
    } catch (e: any) {
      toast.error(`Validation Error: ${e.message}`, { duration: 5000 });
      return;
    }

    try {
      const parsed = YAML.parse(sanitizedYaml);
      const annotations = parsed.metadata?.annotations || {};

      const ignoreWarnings =
        annotations["gitargo.eox.at/ignore-warnings"] === "true" ||
        annotations["gitargo.eox.at/ignore-defaults"] === "true"; // Maintain legacy support

      if (!ignoreWarnings && checkHasWarnings(parsed)) {
        setRunAfterSaveAction(runAfterSave);
        setShowWarningModal(true);
        return;
      }

      executeSave(sanitizedYaml, runAfterSave);
    } catch {
      executeSave(sanitizedYaml, runAfterSave);
    }
  };

  const finalizeSubmission = async (workflow: any) => {
    const submitToast = toast.loading("Submitting execution...");
    try {
      await api.submitExecution(workflow);
      toast.success("Execution submitted successfully!", { id: submitToast });
      setExecutingWorkflow(null);
      if (activePanel !== "runs") setActivePanel("runs");
      setTimeout(fetchExecutions, 1000);
    } catch (error: any) {
      const serverMsg =
        error.response?.data?.message || error.message || "Unknown error";
      toast.error(`Submission failed: ${formatK8sError(serverMsg)}`, {
        id: submitToast,
        duration: 8000
      });
    }
  };

  const executeSave = async (contentToSave: string, runAfterSave = false) => {
    const name = currentFilename;
    if (!name) return;

    const saveToast = toast.loading("Saving workflow...");
    const finalContent = contentToSave;

    try {
      if (!isNewWorkflow) {
        await api.updateWorkflow(
          name,
          contentToSave,
          `Update ${name} via Code Editor`,
          false
        );
      } else {
        await api.createWorkflow(
          name,
          contentToSave,
          `Create ${name} via Code Editor`,
          false
        );
        setCurrentFilename(name);
        navigate(`/edit/${encodeURIComponent(name)}`, { replace: true });
      }

      toast.success("Workflow saved successfully!", { id: saveToast });
      setShowWarningModal(false);

      fetchHistory();
      setOriginalYaml(finalContent);

      if (runAfterSave) {
        try {
          let parsed = YAML.parse(finalContent);

          // If it's a CronWorkflow, we must extract the workflowSpec to run it immediately
          if (parsed.kind === "CronWorkflow") {
            parsed = {
              apiVersion: parsed.apiVersion || "argoproj.io/v1alpha1",
              kind: "Workflow",
              metadata: {
                generateName: (parsed.metadata.name || "cron") + "-",
                namespace: parsed.metadata.namespace,
                labels: {
                  ...parsed.metadata.labels,
                  "workflows.argoproj.io/cron-workflow": parsed.metadata.name,
                  "workflows.argoproj.io/workflow-template":
                    parsed.metadata.name // Add this so it shows up in normal workflow lists too
                }
              },
              spec: parsed.spec?.workflowSpec || {}
            };
          }

          const params = parsed?.spec?.arguments?.parameters || [];
          if (params.length > 0) {
            setExecutingWorkflow(parsed);
          } else {
            await finalizeSubmission(parsed);
          }
        } catch (err: any) {
          toast.error(`Execution failed: ${err.message || "Unknown error"}`);
        }
      }
    } catch (error: any) {
      const msg =
        error.response?.data?.message ||
        error.message ||
        "Failed to save workflow";
      toast.error(`Save Failed: ${msg}`, { id: saveToast, duration: 5000 });
      console.error(error);
      setShowWarningModal(false);
    }
  };

  if (loading) {
    return <div className="p-8">Loading...</div>;
  }

  return (
    <div className="flex flex-col flex-1 h-screen bg-white">
      <Header name={currentFilename} />

      <div className="flex-1 relative flex flex-col">
        {/* Toolbar */}
        <div className="bg-gray-50 border-b border-gray-200 p-2 flex justify-between items-center z-10">
          <div className="flex items-center space-x-2">
            <span className="text-sm font-medium text-gray-500 ml-2">
              Editor
            </span>
          </div>
          <div className="flex space-x-2">
            {!isNewWorkflow && (
              <>
                <button
                  className={`flex space-x-1 items-center px-3 py-1.5 border text-sm font-medium rounded-md transition-colors ${activePanel === "runs" ? "bg-gray-100 border-gray-300 text-gray-800" : "bg-white border-gray-300 text-gray-700 hover:bg-gray-50"}`}
                  onClick={() =>
                    setActivePanel(activePanel === "runs" ? null : "runs")
                  }
                  title="Toggle Runs"
                >
                  <ClockIcon className="w-4 h-4 text-gray-500" />
                  <span>Runs</span>
                </button>
                <button
                  className={`flex space-x-1 items-center px-3 py-1.5 border text-sm font-medium rounded-md transition-colors ${activePanel === "history" ? "bg-gray-100 border-gray-300 text-gray-800" : "bg-white border-gray-300 text-gray-700 hover:bg-gray-50"}`}
                  onClick={() =>
                    setActivePanel(activePanel === "history" ? null : "history")
                  }
                  title="Toggle History"
                >
                  <ServerStackIcon className="w-4 h-4 text-gray-500" />
                  <span>History</span>
                </button>
              </>
            )}
            <button
              className="flex space-x-1 items-center px-3 py-1.5 border border-gray-300 text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 transition-colors"
              onClick={handleOpenSettingsClick}
              title="Configure Profiles"
            >
              <Cog8ToothIcon className="w-4 h-4 text-gray-500" />
              <span>Profiles</span>
            </button>
            {hasChanges ? (
              <>
                <button
                  className="flex space-x-1 items-center px-4 py-1.5 border border-transparent text-sm font-medium rounded-md shadow-sm text-gray-700 bg-white hover:bg-gray-50 border-gray-300 focus:outline-none transition-colors"
                  onClick={() => handleSaveClick()}
                >
                  <CloudArrowUpIcon className="w-4 h-4" />
                  <span>Save</span>
                </button>
                <button
                  className="flex space-x-1 items-center px-4 py-1.5 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-green-600 hover:bg-green-700 focus:outline-none transition-colors"
                  onClick={handleSaveAndRunClick}
                >
                  <PlayIcon className="w-4 h-4" />
                  <span>Save & Run</span>
                </button>
              </>
            ) : (
              <>
                <button
                  className="flex space-x-1 items-center px-4 py-1.5 border text-sm font-medium rounded-md text-gray-400 bg-gray-50 border-gray-200 cursor-not-allowed"
                  disabled={true}
                  title="No changes to save"
                >
                  <CloudArrowUpIcon className="w-4 h-4" />
                  <span>Save</span>
                </button>
                <button
                  className="flex space-x-1 items-center px-4 py-1.5 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-blue-600 hover:bg-blue-700 focus:outline-none transition-colors"
                  onClick={handleRunOnlyClick}
                >
                  <PlayIcon className="w-4 h-4" />
                  <span>Run</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Editor Area */}
        <div className="flex-1 flex overflow-hidden">
          <div
            className={`relative ${activePanel ? "w-2/3 border-r border-gray-200" : "w-full"}`}
          >
            <div className="absolute inset-0 bg-white">
              <CodeEditor
                data={yamlContent}
                language="yaml"
                onChange={(val) => setYamlContent(val)}
                disabled={false}
                lineWrapping={true}
                height="100%"
              />
            </div>
          </div>
          {activePanel === "runs" && (
            <div className="w-1/3 bg-gray-50 overflow-y-auto flex flex-col">
              <div className="p-4 border-b border-gray-200 bg-white flex justify-between items-center sticky top-0 z-10">
                <h3 className="text-sm font-semibold text-gray-700">
                  Recent Runs
                </h3>
              </div>
              <ul className="divide-y divide-gray-200">
                {executions.length === 0 ? (
                  <li className="p-4 text-sm text-gray-500 text-center">
                    No runs available
                  </li>
                ) : (
                  executions.map((exe) => (
                    <li
                      key={exe.metadata.name}
                      className="p-4 hover:bg-gray-100 transition-colors cursor-pointer"
                      onClick={() => {
                        const targetFilename = filename || currentFilename;
                        navigate(`/executions?run=${exe.metadata.name}`, {
                          state: targetFilename
                            ? {
                                from: `/edit/${encodeURIComponent(
                                  targetFilename
                                )}`
                              }
                            : undefined
                        });
                      }}
                    >
                      <div className="flex justify-between items-start mb-1">
                        <span className="text-sm font-medium text-gray-900 truncate">
                          {exe.metadata.name}
                        </span>
                        <span
                          className={`text-xs font-mono px-1.5 py-0.5 rounded ml-2 ${
                            exe.status?.phase === "Succeeded"
                              ? "bg-green-100 text-green-800"
                              : exe.status?.phase === "Failed" ||
                                  exe.status?.phase === "Error"
                                ? "bg-red-100 text-red-800"
                                : exe.status?.phase === "Running"
                                  ? "bg-blue-100 text-blue-800"
                                  : "bg-gray-200 text-gray-800"
                          }`}
                        >
                          {exe.status?.phase || "Pending"}
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-xs text-gray-500 mt-2">
                        <span>
                          Started:{" "}
                          {exe.status?.startedAt
                            ? new Date(exe.status.startedAt).toLocaleString()
                            : "N/A"}
                        </span>
                      </div>
                    </li>
                  ))
                )}
              </ul>
            </div>
          )}
          {activePanel === "history" && (
            <div className="w-1/3 bg-gray-50 overflow-y-auto flex flex-col">
              <div className="p-4 border-b border-gray-200 bg-white flex justify-between items-center sticky top-0 z-10">
                <h3 className="text-sm font-semibold text-gray-700">
                  Commit History
                </h3>
              </div>
              <ul className="divide-y divide-gray-200">
                {history.length === 0 ? (
                  <li className="p-4 text-sm text-gray-500 text-center">
                    No history available
                  </li>
                ) : (
                  history.map((commit) => (
                    <li
                      key={commit.id}
                      className="p-4 hover:bg-gray-100/80 transition-colors"
                    >
                      <div className="flex flex-col mb-1">
                        <span
                          className="text-sm font-medium text-gray-900 truncate"
                          title={commit.message}
                        >
                          {commit.title}
                        </span>
                        <div className="flex justify-between items-center text-xs text-gray-500 mt-1">
                          <span>{commit.author_name}</span>
                          {commit.stats && (
                            <span className="font-mono text-[11px] space-x-1.5 font-semibold">
                              <span className="text-emerald-600">
                                +{commit.stats.additions || 0}
                              </span>
                              <span className="text-rose-600">
                                -{commit.stats.deletions || 0}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex justify-between items-center text-xs text-gray-400 mt-2">
                        <span>
                          {new Date(commit.committed_date).toLocaleString()}
                        </span>
                        <span className="font-mono bg-gray-200 px-1.5 py-0.5 rounded text-[10px] text-gray-700">
                          {commit.short_id}
                        </span>
                      </div>

                      {/* History Actions */}
                      <div className="flex space-x-2 mt-3 pt-2.5 border-t border-gray-200">
                        <button
                          type="button"
                          onClick={() =>
                            handleViewDiff(
                              commit.id,
                              commit.short_id,
                              commit.title
                            )
                          }
                          className="flex-1 px-2 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded border border-blue-200 transition-colors text-center"
                        >
                          View Diff
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleRestoreState(commit.id, commit.short_id)
                          }
                          className="px-2.5 py-1 text-xs font-semibold text-gray-700 bg-white hover:bg-gray-100 rounded border border-gray-300 transition-colors"
                        >
                          Restore State
                        </button>
                      </div>
                    </li>
                  ))
                )}
              </ul>
            </div>
          )}
        </div>
      </div>
      {showWarningModal && (
        <div className="fixed z-50 inset-0 overflow-y-auto">
          <div className="justify-center items-center flex overflow-x-hidden overflow-y-auto fixed inset-0 outline-none focus:outline-none px-4 py-6">
            <div
              onClick={() => setShowWarningModal(false)}
              className="opacity-40 fixed inset-0 z-40 bg-black backdrop-blur-sm"
            ></div>
            <div className="relative w-full max-w-md z-50">
              <div className="border-0 rounded-xl shadow-2xl relative flex flex-col w-full bg-white outline-none focus:outline-none overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 bg-yellow-50 border-b border-yellow-100">
                  <div className="flex items-center space-x-2">
                    <h3 className="text-base font-bold text-yellow-800 flex items-center">
                      ⚠️ Configuration Warnings Detected
                    </h3>
                  </div>
                </div>

                {/* Body */}
                <div className="px-6 py-6 bg-white space-y-4 text-sm text-gray-700">
                  <p className="leading-relaxed">
                    There are some missing or unsupported scheduling/resources
                    configurations found in this workflow template.
                  </p>
                  <p className="text-xs text-gray-500 leading-relaxed bg-gray-50 p-2.5 rounded border border-gray-100">
                    Specifically, the service account or node tolerations do not
                    match the recommended cluster settings.
                  </p>
                  <label className="flex items-start space-x-3 mt-4 p-2 bg-yellow-50/50 border border-yellow-100 rounded-lg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ignoreWarningsChecked}
                      onChange={(e) =>
                        setIgnoreWarningsChecked(e.target.checked)
                      }
                      className="h-4 w-4 mt-0.5 text-yellow-600 focus:ring-yellow-500 border-gray-300 rounded"
                    />
                    <span className="text-xs text-gray-600 leading-normal">
                      Do not warn me again for this workflow. (This will write
                      an ignore annotation to the YAML).
                    </span>
                  </label>
                </div>

                {/* Footer */}
                <div className="flex items-center justify-end px-6 py-4 bg-gray-50 border-t border-gray-200 space-x-3">
                  <button
                    onClick={handleReviewClick}
                    className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors shadow-sm"
                  >
                    Review Configuration
                  </button>
                  <button
                    onClick={handleSaveAnywayClick}
                    className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
                  >
                    Save Anyway
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {executingWorkflow && (
        <SubmitWorkflowModal
          workflow={executingWorkflow}
          onClose={() => setExecutingWorkflow(null)}
          onSubmit={finalizeSubmission}
        />
      )}
      {showSettingsModal && (
        <div className="fixed z-50 inset-0 overflow-y-auto">
          <div className="justify-center items-center flex overflow-x-hidden overflow-y-auto fixed inset-0 outline-none focus:outline-none px-4 py-6">
            <div
              onClick={() => setShowSettingsModal(false)}
              className="opacity-40 fixed inset-0 z-40 bg-black backdrop-blur-sm"
            ></div>
            <div className="relative w-full max-w-lg z-50">
              <div className="border-0 rounded-xl shadow-2xl relative flex flex-col w-full bg-white outline-none focus:outline-none overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 bg-gray-50 border-b border-gray-200">
                  <div className="flex items-center space-x-2">
                    <div className="p-1.5 bg-blue-100 rounded-lg">
                      <Cog8ToothIcon className="w-5 h-5 text-blue-600" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-gray-900">
                        Profiles
                      </h3>
                      <p className="text-xs text-gray-500 font-medium">
                        Configure step container resource profiles
                      </p>
                    </div>
                  </div>
                </div>

                {/* Body */}
                <div className="px-6 py-6 max-h-[60vh] overflow-y-auto bg-white">
                  <ResourcePlacementForm
                    state={schedulingState}
                    onChange={setSchedulingState}
                    availableTemplates={availableTemplates}
                    config={config}
                  />
                </div>

                {/* Footer */}
                <div className="flex items-center justify-end px-6 py-4 bg-gray-50 border-t border-gray-200 space-x-3">
                  <button
                    onClick={() => setShowSettingsModal(false)}
                    className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveSettings}
                    className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors shadow-sm"
                  >
                    Apply & Update YAML
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Diff Modal */}
      {diffState && (
        <div className="fixed z-50 inset-0 overflow-y-auto">
          <div className="justify-center items-center flex fixed inset-0 z-50 p-4">
            <div
              onClick={() => setDiffState(null)}
              className="opacity-50 fixed inset-0 bg-black backdrop-blur-sm"
            ></div>
            <div className="relative w-full max-w-5xl z-50 bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col h-[85vh]">
              {/* Header */}
              <div className="flex items-center justify-between px-6 py-4 bg-gray-50 border-b border-gray-200">
                <div>
                  <h3 className="text-base font-bold text-gray-900">
                    Compare Diff: {diffState.title}
                  </h3>
                  <p className="text-xs text-gray-500 font-mono mt-0.5">
                    Commit {diffState.shortId} (Original) vs Current Editor
                    State (Modified)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDiffState(null)}
                  className="text-gray-400 hover:text-gray-600 transition-colors text-xl font-bold px-2"
                >
                  ✕
                </button>
              </div>

              {/* Body: Monaco Diff Editor */}
              <div
                className={`flex-1 w-full ${isDark ? "bg-gray-900" : "bg-white"}`}
              >
                <DiffEditor
                  height="100%"
                  language="yaml"
                  original={diffState.content}
                  modified={yamlContent}
                  theme={isDark ? "vs-dark" : "vs-light"}
                  keepCurrentOriginalModel={false}
                  keepCurrentModifiedModel={false}
                  options={{
                    readOnly: true,
                    renderSideBySide: true,
                    minimap: { enabled: false },
                    scrollBeyondLastLine: false,
                    fontSize: 12
                  }}
                />
              </div>

              {/* Footer */}
              <div className="flex justify-between items-center px-6 py-3 bg-gray-50 border-t border-gray-200">
                <span className="text-xs text-gray-500">
                  You can copy changes from the diff editor or restore the
                  commit version directly.
                </span>
                <div className="flex space-x-3">
                  <button
                    type="button"
                    onClick={() => setDiffState(null)}
                    className="px-4 py-1.5 text-xs font-semibold text-gray-700 bg-white border border-gray-300 rounded hover:bg-gray-50 transition-colors"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleRestoreState(diffState.commitId, diffState.shortId)
                    }
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded hover:bg-blue-700 transition-colors shadow-sm"
                  >
                    Restore This Version
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
