export type PodStatus = 'Running' | 'Pending' | 'Failed' | 'Starting' | 'Error' | 'CrashLoopBackOff';

export interface Pod {
  id: string;
  name: string;
  status: PodStatus;
  restarts: number;
  cpu: number; // percentage
  memory: number; // percentage
  storage: number; // percentage
  startTime: string;
}

export interface K8sService {
  id: string;
  name: string;
  type: 'frontend' | 'auth' | 'payment' | 'database' | 'analytics';
  pods: Pod[];
  endpoints: string[];
  namespace: string;
  labels: Record<string, string>;
}

export interface Namespace {
  id: string;
  name: string;
  status: 'Active' | 'Terminating';
}

export interface TrafficEvent {
  id: string;
  sourceId: string;
  targetId: string;
  type: 'request' | 'response';
  status: 'success' | 'error';
  timestamp: string;
}

export interface MetricDataPoint {
  timestamp: string;
  value: number;
}

export interface HistoricalMetrics {
  cpu: MetricDataPoint[];
  memory: MetricDataPoint[];
  network: MetricDataPoint[];
  restarts: MetricDataPoint[];
  storage: MetricDataPoint[];
  diskIO: MetricDataPoint[];
}

export interface RBACPolicy {
  id: string;
  name: string;
  role: string;
  subject: string;
  type: 'ServiceAccount' | 'User' | 'Group';
  namespace: string;
  permissions: string[];
}
