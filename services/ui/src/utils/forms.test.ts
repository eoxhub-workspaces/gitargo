import { describe, it, expect } from "vitest";
import {
  translateKubespawnerOverride,
  isAffinityEqual,
  matchProfileForTemplate
} from "./forms";
import {
  injectResourcesAndScheduling,
  extractResourcesAndScheduling
} from "../components/CodeProject";

describe("forms utils - node_affinity_required and profile handling", () => {
  const sampleProfileWithNodeAffinity = {
    display_name: "2 GB RAM, 1 CPUs",
    kubespawner_override: {
      mem_guarantee: "1.8G",
      mem_limit: "2G",
      cpu_guarantee: 0.5,
      cpu_limit: 1.0,
      node_affinity_required: [
        {
          matchExpressions: [
            {
              key: "cce.cloud.com/cce-nodepool",
              operator: "In",
              values: ["worker", "user"]
            }
          ]
        }
      ],
      allowed_groups: ["/hub-test-ws1", "/hub-test-ws2", "/hub-test-ws5"],
      tolerations: [
        {
          key: "hub.jupyter.org/dedicated",
          operator: "Equal",
          value: "user",
          effect: "NoSchedule"
        },
        {
          key: "hub.jupyter.org_dedicated",
          operator: "Equal",
          value: "user",
          effect: "NoSchedule"
        }
      ]
    }
  };

  const sampleProfileWithNodeSelector = {
    display_name: "GPU Profile",
    kubespawner_override: {
      mem_guarantee: "10.8G",
      mem_limit: "12G",
      cpu_guarantee: 1.5,
      cpu_limit: 3,
      extra_resource_limits: {
        "nvidia.com/gpu": "1"
      },
      node_selector: {
        "cce.cloud.com/cce-nodepool": "userg"
      },
      tolerations: [
        {
          key: "hub.jupyter.org/dedicated",
          operator: "Equal",
          value: "user",
          effect: "NoSchedule"
        }
      ]
    }
  };

  describe("translateKubespawnerOverride", () => {
    it("should handle undefined or empty override gracefully", () => {
      const translated = translateKubespawnerOverride(undefined);
      expect(translated.resources).toEqual({});
      expect(translated.tolerations).toEqual([]);
      expect(translated.nodeSelector).toEqual({});
      expect(translated.affinity).toBeUndefined();
    });

    it("should correctly translate node_affinity_required to Kubernetes nodeAffinity structure", () => {
      const override = sampleProfileWithNodeAffinity.kubespawner_override;
      const translated = translateKubespawnerOverride(override);

      expect(translated.affinity).toBeDefined();
      expect(
        translated.affinity.nodeAffinity
          .requiredDuringSchedulingIgnoredDuringExecution.nodeSelectorTerms
      ).toEqual([
        {
          matchExpressions: [
            {
              key: "cce.cloud.com/cce-nodepool",
              operator: "In",
              values: ["worker", "user"]
            }
          ]
        }
      ]);
      expect(translated.nodeSelector).toEqual({});
      expect(translated.resources.requests.cpu).toBe("500m");
      expect(translated.resources.limits.cpu).toBe("1");
      expect(translated.resources.requests.memory).toBe("1800M");
      expect(translated.resources.limits.memory).toBe("2000M");
    });

    it("should translate node_selector when node_affinity_required is not set", () => {
      const override = sampleProfileWithNodeSelector.kubespawner_override;
      const translated = translateKubespawnerOverride(override);

      expect(translated.nodeSelector).toEqual({
        "cce.cloud.com/cce-nodepool": "userg"
      });
      expect(translated.affinity).toBeUndefined();
      expect(translated.resources.limits["nvidia.com/gpu"]).toBe("1");
    });

    it("should merge explicit affinity with node_affinity_required if both are present", () => {
      const override = {
        affinity: {
          podAntiAffinity: {
            requiredDuringSchedulingIgnoredDuringExecution: []
          }
        },
        node_affinity_required: [
          {
            matchExpressions: [
              {
                key: "pool",
                operator: "In",
                values: ["pool-a"]
              }
            ]
          }
        ]
      };

      const translated = translateKubespawnerOverride(override);
      expect(translated.affinity.podAntiAffinity).toBeDefined();
      expect(
        translated.affinity.nodeAffinity
          .requiredDuringSchedulingIgnoredDuringExecution.nodeSelectorTerms
      ).toEqual([
        {
          matchExpressions: [
            {
              key: "pool",
              operator: "In",
              values: ["pool-a"]
            }
          ]
        }
      ]);
    });
  });

  describe("isAffinityEqual", () => {
    it("returns true when both are undefined or empty", () => {
      expect(isAffinityEqual(undefined, undefined)).toBe(true);
      expect(isAffinityEqual({}, undefined)).toBe(true);
      expect(isAffinityEqual(undefined, {})).toBe(true);
      expect(isAffinityEqual({}, {})).toBe(true);
    });

    it("returns false when one is empty and the other is defined", () => {
      const affinity = {
        nodeAffinity: {
          requiredDuringSchedulingIgnoredDuringExecution: {
            nodeSelectorTerms: [{ matchExpressions: [] }]
          }
        }
      };
      expect(isAffinityEqual(affinity, undefined)).toBe(false);
      expect(isAffinityEqual(undefined, affinity)).toBe(false);
      expect(isAffinityEqual(affinity, {})).toBe(false);
    });

    it("returns true for identical affinity configurations", () => {
      const a = {
        nodeAffinity: {
          requiredDuringSchedulingIgnoredDuringExecution: {
            nodeSelectorTerms: [
              {
                matchExpressions: [
                  {
                    key: "cce.cloud.com/cce-nodepool",
                    operator: "In",
                    values: ["worker", "user"]
                  }
                ]
              }
            ]
          }
        }
      };
      const b = JSON.parse(JSON.stringify(a));
      expect(isAffinityEqual(a, b)).toBe(true);
    });

    it("returns true even if values in matchExpressions are in different order", () => {
      const a = {
        nodeAffinity: {
          requiredDuringSchedulingIgnoredDuringExecution: {
            nodeSelectorTerms: [
              {
                matchExpressions: [
                  {
                    key: "cce.cloud.com/cce-nodepool",
                    operator: "In",
                    values: ["worker", "user"]
                  }
                ]
              }
            ]
          }
        }
      };
      const b = {
        nodeAffinity: {
          requiredDuringSchedulingIgnoredDuringExecution: {
            nodeSelectorTerms: [
              {
                matchExpressions: [
                  {
                    key: "cce.cloud.com/cce-nodepool",
                    operator: "In",
                    values: ["user", "worker"]
                  }
                ]
              }
            ]
          }
        }
      };
      expect(isAffinityEqual(a, b)).toBe(true);
    });

    it("returns false if matchExpression keys or operators differ", () => {
      const a = {
        nodeAffinity: {
          requiredDuringSchedulingIgnoredDuringExecution: {
            nodeSelectorTerms: [
              {
                matchExpressions: [
                  {
                    key: "cce.cloud.com/cce-nodepool",
                    operator: "In",
                    values: ["worker"]
                  }
                ]
              }
            ]
          }
        }
      };
      const b = {
        nodeAffinity: {
          requiredDuringSchedulingIgnoredDuringExecution: {
            nodeSelectorTerms: [
              {
                matchExpressions: [
                  {
                    key: "other-key",
                    operator: "In",
                    values: ["worker"]
                  }
                ]
              }
            ]
          }
        }
      };
      expect(isAffinityEqual(a, b)).toBe(false);
    });
  });

  describe("matchProfileForTemplate", () => {
    const configProfiles = {
      mem_2: sampleProfileWithNodeAffinity,
      gpu: sampleProfileWithNodeSelector
    };

    it("should match template with node_affinity_required to mem_2", () => {
      const translated = translateKubespawnerOverride(
        sampleProfileWithNodeAffinity.kubespawner_override
      );

      const template = {
        name: "main",
        container: {
          resources: translated.resources
        },
        tolerations: translated.tolerations,
        affinity: translated.affinity
      };

      const matchedKey = matchProfileForTemplate(template, configProfiles);
      expect(matchedKey).toBe("mem_2");
    });

    it("should return custom when template has matching resources/tolerations but missing affinity", () => {
      const translated = translateKubespawnerOverride(
        sampleProfileWithNodeAffinity.kubespawner_override
      );

      const templateWithoutAffinity = {
        name: "main",
        container: {
          resources: translated.resources
        },
        tolerations: translated.tolerations
        // affinity intentionally omitted
      };

      const matchedKey = matchProfileForTemplate(
        templateWithoutAffinity,
        configProfiles
      );
      expect(matchedKey).toBe("custom");
    });

    it("should match template with nodeSelector to gpu", () => {
      const translated = translateKubespawnerOverride(
        sampleProfileWithNodeSelector.kubespawner_override
      );

      const template = {
        name: "main",
        container: {
          resources: translated.resources
        },
        tolerations: translated.tolerations,
        nodeSelector: translated.nodeSelector
      };

      const matchedKey = matchProfileForTemplate(template, configProfiles);
      expect(matchedKey).toBe("gpu");
    });

    it("should return custom when template nodeSelector differs", () => {
      const translated = translateKubespawnerOverride(
        sampleProfileWithNodeSelector.kubespawner_override
      );

      const template = {
        name: "main",
        container: {
          resources: translated.resources
        },
        tolerations: translated.tolerations,
        nodeSelector: { "cce.cloud.com/cce-nodepool": "other" }
      };

      const matchedKey = matchProfileForTemplate(template, configProfiles);
      expect(matchedKey).toBe("custom");
    });
  });

  describe("injectResourcesAndScheduling with profiles", () => {
    const configProfiles = {
      mem_2: sampleProfileWithNodeAffinity,
      gpu: sampleProfileWithNodeSelector
    };

    it("should inject affinity into workflow template when mem_2 profile is selected", () => {
      const parsedWorkflow = {
        apiVersion: "argoproj.io/v1alpha1",
        kind: "Workflow",
        metadata: { name: "test-wf" },
        spec: {
          templates: [
            {
              name: "worker-step",
              container: {
                image: "ubuntu:latest"
              }
            }
          ]
        }
      };

      const updated = injectResourcesAndScheduling(
        parsedWorkflow,
        {
          workspaceIdentifier: "my-ns",
          templateProfiles: { "worker-step": "mem_2" }
        },
        configProfiles
      );

      const tpl = updated.spec.templates[0];
      expect(tpl.affinity).toBeDefined();
      expect(
        tpl.affinity.nodeAffinity.requiredDuringSchedulingIgnoredDuringExecution
          .nodeSelectorTerms[0].matchExpressions[0].values
      ).toEqual(["worker", "user"]);
      expect(tpl.nodeSelector).toBeUndefined();
      expect(tpl.container.resources.limits.cpu).toBe("1");
      expect(tpl.container.resources.limits.memory).toBe("2000M");

      // Verify extractResourcesAndScheduling detects mem_2
      const extracted = extractResourcesAndScheduling(updated, configProfiles);
      expect(extracted.templateProfiles["worker-step"]).toBe("mem_2");
    });

    it("should remove affinity and set nodeSelector when switching from mem_2 to gpu", () => {
      const parsedWorkflow = {
        apiVersion: "argoproj.io/v1alpha1",
        kind: "Workflow",
        metadata: { name: "test-wf" },
        spec: {
          templates: [
            {
              name: "worker-step",
              affinity: {
                nodeAffinity: {
                  requiredDuringSchedulingIgnoredDuringExecution: {
                    nodeSelectorTerms: [{ matchExpressions: [] }]
                  }
                }
              },
              container: {
                image: "ubuntu:latest"
              }
            }
          ]
        }
      };

      const updated = injectResourcesAndScheduling(
        parsedWorkflow,
        {
          workspaceIdentifier: "my-ns",
          templateProfiles: { "worker-step": "gpu" }
        },
        configProfiles
      );

      const tpl = updated.spec.templates[0];
      expect(tpl.affinity).toBeUndefined();
      expect(tpl.nodeSelector).toEqual({
        "cce.cloud.com/cce-nodepool": "userg"
      });
      expect(tpl.container.resources.limits["nvidia.com/gpu"]).toBe("1");

      // Verify extractResourcesAndScheduling detects gpu
      const extracted = extractResourcesAndScheduling(updated, configProfiles);
      expect(extracted.templateProfiles["worker-step"]).toBe("gpu");
    });

    it("should remove nodeSelector and set affinity when switching from gpu to mem_2", () => {
      const parsedWorkflow = {
        apiVersion: "argoproj.io/v1alpha1",
        kind: "Workflow",
        metadata: { name: "test-wf" },
        spec: {
          templates: [
            {
              name: "worker-step",
              nodeSelector: {
                "cce.cloud.com/cce-nodepool": "userg"
              },
              container: {
                image: "ubuntu:latest"
              }
            }
          ]
        }
      };

      const updated = injectResourcesAndScheduling(
        parsedWorkflow,
        {
          workspaceIdentifier: "my-ns",
          templateProfiles: { "worker-step": "mem_2" }
        },
        configProfiles
      );

      const tpl = updated.spec.templates[0];
      expect(tpl.nodeSelector).toBeUndefined();
      expect(tpl.affinity).toBeDefined();
      expect(
        tpl.affinity.nodeAffinity.requiredDuringSchedulingIgnoredDuringExecution
          .nodeSelectorTerms[0].matchExpressions[0].key
      ).toBe("cce.cloud.com/cce-nodepool");

      // Verify extractResourcesAndScheduling detects mem_2
      const extracted = extractResourcesAndScheduling(updated, configProfiles);
      expect(extracted.templateProfiles["worker-step"]).toBe("mem_2");
    });
  });
});
