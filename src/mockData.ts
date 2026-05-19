import { K8sService, Namespace, Pod, PodStatus, RBACPolicy } from './types';

const generatePod = (serviceName: string, index: number, status: PodStatus = 'Running'): Pod => ({
  id: `${serviceName}-pod-${index}`,
  name: `${serviceName}-${Math.random().toString(36).substring(7)}`,
  status,
  restarts: Math.floor(Math.random() * 2),
  cpu: Math.random() * 100,
  memory: Math.random() * 100,
  storage: Math.random() * 100,
  startTime: new Date(Date.now() - Math.random() * 10000000).toISOString(),
});

export const MOCK_NAMESPACES: Namespace[] = [
  { id: 'ns-prod', name: 'production', status: 'Active' },
  { id: 'ns-staging', name: 'staging', status: 'Active' },
  { id: 'ns-monitoring', name: 'monitoring', status: 'Active' },
];

export const MOCK_SERVICES: K8sService[] = [
  {
    id: 'svc-frontend',
    name: 'frontend-service',
    type: 'frontend',
    namespace: 'production',
    pods: Array.from({ length: 3 }, (_, i) => generatePod('frontend', i)),
    endpoints: ['10.0.1.5', '10.0.1.6'],
    labels: { app: 'frontend', tier: 'ui' },
  },
  {
    id: 'svc-auth',
    name: 'auth-service',
    type: 'auth',
    namespace: 'production',
    pods: Array.from({ length: 2 }, (_, i) => generatePod('auth', i)),
    endpoints: ['10.0.2.10'],
    labels: { app: 'auth', tier: 'security' },
  },
  {
    id: 'svc-payment',
    name: 'payment-service',
    type: 'payment',
    namespace: 'production',
    pods: Array.from({ length: 2 }, (_, i) => generatePod('payment', i)),
    endpoints: ['10.0.3.15'],
    labels: { app: 'payment', tier: 'backend' },
  },
  {
    id: 'svc-db',
    name: 'database-service',
    type: 'database',
    namespace: 'production',
    pods: [generatePod('postgres', 0)],
    endpoints: ['10.0.4.1'],
    labels: { app: 'database', db: 'postgresql' },
  },
  {
    id: 'svc-analytics',
    name: 'analytics-service',
    type: 'analytics',
    namespace: 'production',
    pods: Array.from({ length: 4 }, (_, i) => generatePod('analytics', i)),
    endpoints: ['10.0.5.20'],
    labels: { app: 'analytics', worker: 'true' },
  },
  {
    id: 'svc-frontend-staging',
    name: 'frontend-service-staging',
    type: 'frontend',
    namespace: 'staging',
    pods: [generatePod('frontend-staging', 0)],
    endpoints: ['10.0.6.10'],
    labels: { app: 'frontend', tier: 'ui', env: 'staging' },
  },
  {
    id: 'svc-prom-monitoring',
    name: 'prometheus-server',
    type: 'analytics',
    namespace: 'monitoring',
    pods: [generatePod('prometheus', 0)],
    endpoints: ['10.0.7.50'],
    labels: { app: 'prometheus', tier: 'monitoring' },
  },
];

export const MOCK_RBAC_POLICIES: RBACPolicy[] = [
  {
    id: 'rbac-1',
    name: 'pod-reader-binding',
    role: 'pod-reader',
    subject: 'default-sa',
    type: 'ServiceAccount',
    namespace: 'production',
    permissions: ['get', 'watch', 'list'],
  },
  {
    id: 'rbac-2',
    name: 'admin-binding',
    role: 'cluster-admin',
    subject: 'admin-user',
    type: 'User',
    namespace: 'all',
    permissions: ['*'],
  },
  {
    id: 'rbac-3',
    name: 'analytics-writer-binding',
    role: 'data-writer',
    subject: 'analytics-sa',
    type: 'ServiceAccount',
    namespace: 'production',
    permissions: ['create', 'update', 'patch'],
  },
  {
    id: 'rbac-4',
    name: 'viewer-group-binding',
    role: 'view',
    subject: 'dev-team',
    type: 'Group',
    namespace: 'staging',
    permissions: ['get', 'list'],
  },
];
