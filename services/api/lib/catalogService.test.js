const test = require('node:test');
const assert = require('node:assert');
const {
  getDbCredentials,
  fetchExternalCatalog,
  extractWorkflowCollectionMappings,
  getCatalogCollectionsData
} = require('./catalogService');

test('getDbCredentials reads from environment variables override', async () => {
  const origDb = process.env.EOAPI_DB_NAME;
  const origHost = process.env.EOAPI_DB_HOST;
  try {
    process.env.EOAPI_DB_NAME = 'test_pgstac';
    process.env.EOAPI_DB_HOST = 'db.internal';
    process.env.EOAPI_DB_PORT = '5433';
    process.env.EOAPI_DB_USER = 'reader';
    process.env.EOAPI_DB_PASSWORD = 'secret_password';

    const creds = await getDbCredentials('default', null);
    assert.deepStrictEqual(creds, {
      database: 'test_pgstac',
      host: 'db.internal',
      port: 5433,
      user: 'reader',
      password: 'secret_password'
    });
  } finally {
    if (origDb) process.env.EOAPI_DB_NAME = origDb;
    else delete process.env.EOAPI_DB_NAME;
    if (origHost) process.env.EOAPI_DB_HOST = origHost;
    else delete process.env.EOAPI_DB_HOST;
    delete process.env.EOAPI_DB_PORT;
    delete process.env.EOAPI_DB_USER;
    delete process.env.EOAPI_DB_PASSWORD;
  }
});

test('getDbCredentials decodes Kubernetes secret data', async () => {
  const mockCoreV1Api = {
    readNamespacedSecret: async () => ({
      data: {
        dbname: Buffer.from('k8s_pgstac').toString('base64'),
        host: Buffer.from('postgres-eoapi.svc').toString('base64'),
        port: Buffer.from('5432').toString('base64'),
        user: Buffer.from('stac_user').toString('base64'),
        password: Buffer.from('p@ssw0rd').toString('base64')
      }
    })
  };

  const creds = await getDbCredentials('hub-test-ws1', mockCoreV1Api);
  assert.strictEqual(creds.database, 'k8s_pgstac');
  assert.strictEqual(creds.host, 'postgres-eoapi.svc');
  assert.strictEqual(creds.user, 'stac_user');
  assert.strictEqual(creds.port, 5432);
});

test('extractWorkflowCollectionMappings extracts single and multiple collection annotations', async () => {
  const mockCustomObjectsApi = {
    listNamespacedCustomObject: async () => ({
      items: [
        {
          metadata: {
            name: 'pipeline-no2-daily',
            annotations: {
              'gitargo.eox.at/collections': 'NO2_daily, methane_monitoring'
            },
            labels: {
              'workflows.argoproj.io/creator': 'daniel'
            }
          },
          status: {
            phase: 'Succeeded',
            startedAt: '2026-12-10T10:00:00Z'
          }
        },
        {
          metadata: {
            name: 'pipeline-sentinel2',
            annotations: {
              'gitargo.eox.at/collections': '["sentinel-2-l2a"]'
            }
          },
          status: {
            phase: 'Running',
            startedAt: '2026-12-16T08:00:00Z'
          }
        }
      ]
    })
  };

  const mappings = await extractWorkflowCollectionMappings(mockCustomObjectsApi, 'test-ns');
  assert.strictEqual(mappings.has('NO2_daily'), true);
  assert.strictEqual(mappings.get('NO2_daily')[0].name, 'pipeline-no2-daily');
  assert.strictEqual(mappings.get('NO2_daily')[0].user, 'daniel');

  assert.strictEqual(mappings.has('methane_monitoring'), true);
  assert.strictEqual(mappings.get('methane_monitoring')[0].name, 'pipeline-no2-daily');

  assert.strictEqual(mappings.has('sentinel-2-l2a'), true);
  assert.strictEqual(mappings.get('sentinel-2-l2a')[0].name, 'pipeline-sentinel2');
  assert.strictEqual(mappings.get('sentinel-2-l2a')[0].phase, 'Running');
});

test('getCatalogCollectionsData returns unconfigured when no DB and no external catalog', async () => {
  const result = await getCatalogCollectionsData({
    namespace: 'test-ns',
    coreV1Api: null,
    customObjectsApi: null,
    externalCatalogUrl: null
  });

  assert.strictEqual(result.configured, false);
  assert.strictEqual(result.collections.length, 0);
});

