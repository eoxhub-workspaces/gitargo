const test = require('node:test');
const assert = require('node:assert');
const { createConfigRouter } = require('./configRoutes');

test('configRoutes resolves application version from root package.json', () => {
  const mockCtx = {
    BASE_PATH: '',
    hasWorkspaceGroupAccess: () => true,
    MULTI_TENANT_MODE: false,
    ARGO_PROFILES: {},
    EPHEMERAL_VOLUME_CONFIG: {},
    ENABLE_WORKFLOWS: true,
    ENABLE_OGC_PACKAGES: true,
    ENABLE_APPLICATIONS: true
  };

  const router = createConfigRouter(mockCtx);
  assert(router, 'Router should be created');

  // Find the /config route handler
  const route = router.stack.find(s => s.route && s.route.path === '/config');
  assert(route, 'GET /config route should exist');

  const req = { user: { preferred_username: 'testuser' } };
  let jsonResponse = null;
  const res = {
    json: (data) => {
      jsonResponse = data;
    }
  };

  // Execute route handler
  route.route.stack[0].handle(req, res);

  const expectedVersion = require('../../../package.json').version;
  assert(jsonResponse, 'Response should be returned');
  assert.strictEqual(jsonResponse.version, expectedVersion);
});

test('configRoutes exposes ARGO_PROFILES with node_affinity_required', () => {
  const profileWithAffinity = {
    mem_2: {
      display_name: '2 GB RAM, 1 CPUs',
      kubespawner_override: {
        mem_guarantee: '1.8G',
        mem_limit: '2G',
        cpu_guarantee: 0.5,
        cpu_limit: 1.0,
        node_affinity_required: [
          {
            matchExpressions: [
              {
                key: 'cce.cloud.com/cce-nodepool',
                operator: 'In',
                values: ['worker', 'user']
              }
            ]
          }
        ],
        allowed_groups: ['/hub-test-ws1', '/hub-test-ws2'],
        tolerations: [
          {
            key: 'hub.jupyter.org/dedicated',
            operator: 'Equal',
            value: 'user',
            effect: 'NoSchedule'
          }
        ]
      }
    }
  };

  const mockCtx = {
    BASE_PATH: '',
    hasWorkspaceGroupAccess: () => true,
    MULTI_TENANT_MODE: false,
    ARGO_PROFILES: profileWithAffinity,
    EPHEMERAL_VOLUME_CONFIG: {},
    ENABLE_WORKFLOWS: true,
    ENABLE_OGC_PACKAGES: true,
    ENABLE_APPLICATIONS: true
  };

  const router = createConfigRouter(mockCtx);
  const route = router.stack.find(s => s.route && s.route.path === '/config');
  const req = { user: { preferred_username: 'testuser' } };
  let jsonResponse = null;
  const res = { json: (data) => { jsonResponse = data; } };

  route.route.stack[0].handle(req, res);

  assert.ok(jsonResponse.profiles.mem_2);
  assert.deepStrictEqual(
    jsonResponse.profiles.mem_2.kubespawner_override.node_affinity_required,
    profileWithAffinity.mem_2.kubespawner_override.node_affinity_required
  );
});

test('parseEnvJson cleans trailing commas and parses robustly', () => {
  const { parseEnvJson } = require('../lib/configHelpers');
  const rawWithCommas = `{
    "mem_2": {
      "display_name": "2 GB RAM, 1 CPUs",
      "kubespawner_override": {
        "node_affinity_required": [
          {
            "matchExpressions": [
              {
                "key": "cce.cloud.com/cce-nodepool",
                "operator": "In",
                "values": [ "worker", "user", ],
              },
            ],
          },
        ],
      },
    },
  },,`;

  const parsed = parseEnvJson(rawWithCommas, {});
  assert.ok(parsed.mem_2);
  assert.strictEqual(parsed.mem_2.display_name, '2 GB RAM, 1 CPUs');
  assert.deepStrictEqual(
    parsed.mem_2.kubespawner_override.node_affinity_required[0].matchExpressions[0].values,
    ['worker', 'user']
  );
});
