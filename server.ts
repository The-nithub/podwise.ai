import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import * as k8s from '@kubernetes/client-node';
import yaml from 'js-yaml';

dotenv.config();

// Global K8s State
let kubeConfig: k8s.KubeConfig | null = null;
let k8sApi: k8s.CoreV1Api | null = null;
let k8sMetricsApi: k8s.CustomObjectsApi | null = null; // For metrics-server integration (optional)

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // Gemini API Initialization
  const ai = new GoogleGenAI({ 
    apiKey: process.env.GEMINI_API_KEY || "",
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      }
    }
  });

  // --- K8S INTEGRATION ROUTES ---

  app.post("/api/k8s/connect", (req, res) => {
    console.log("K8s Connect Attempt received...");
    try {
      let { yamlConfig } = req.body;
      const originalYaml = yamlConfig; // Keep original for manifest parsing
      console.log("Yaml config present:", !!yamlConfig);
      const kc = new k8s.KubeConfig();
      if (yamlConfig) {
        // Trim whitespace and handle potential multi-document separators
        yamlConfig = yamlConfig.trim();
        
        // If there are multiple documents (separated by ---), take the first non-empty one
        // that looks like a valid K8s config (contains 'apiVersion' or 'clusters')
        if (yamlConfig.includes('---')) {
          const documents = yamlConfig.split('---').map((d: string) => d.trim()).filter((d: string) => d.length > 0);
          const configDoc = documents.find((d: string) => d.includes('apiVersion') && (d.includes('clusters') || d.includes('contexts')));
          if (configDoc) {
            yamlConfig = configDoc;
          }
        }
        
        kc.loadFromString(yamlConfig);
      } else {
        console.log("Loading default kubeconfig");
        kc.loadFromDefault();
      }
      
      kubeConfig = kc;
      k8sApi = kc.makeApiClient(k8s.CoreV1Api);
      // Metrics API (Custom Objects for metrics.k8s.io)
      k8sMetricsApi = kc.makeApiClient(k8s.CustomObjectsApi);

      console.log("K8s Config loaded. Context:", kc.getCurrentContext());
      // Attempt to parse any resource manifests included in the uploaded YAML
      let manifests: any[] = [];
      try {
        // Parse ALL documents from the ORIGINAL YAML (includes both kubeconfig + manifests)
        const allDocs = yaml.loadAll(originalYaml || '') as any[];
        // Filter out the kubeconfig document (kind is undefined for kubeconfig), keep only K8s resources
        manifests = allDocs.filter((doc: any) => doc && typeof doc === 'object' && doc.kind);
        console.log("Parsed manifests count:", manifests.length);
      } catch (e) {
        // ignore parse errors for manifests
        console.warn("Manifest parse error:", e);
      }

      // Build a discovery from manifests so the UI can update even when the API server is unreachable
      const buildDiscoveryFromManifests = (docs: any[]) => {
        const namespaces = new Set<string>();
        const pods: any[] = [];
        const services: any[] = [];
        const rbac: any[] = [];

        docs.forEach((doc: any) => {
          if (!doc || typeof doc !== 'object' || !doc.kind) return;
          const kind = doc.kind;
          const meta = doc.metadata || {};
          const ns = meta.namespace || (doc?.context?.namespace) || 'default';
          namespaces.add(ns);

          if (kind === 'Service') {
            services.push({ id: meta.name, name: meta.name, namespace: ns, type: doc.spec?.type || 'ClusterIP', selector: doc.spec?.selector || {}, ports: doc.spec?.ports || [] });
          }

          if (kind === 'Deployment' || kind === 'StatefulSet') {
            const replicas = doc.spec?.replicas || (kind === 'StatefulSet' ? 1 : 1);
            const templateLabels = doc.spec?.template?.metadata?.labels || {};
            for (let i = 0; i < replicas; i++) {
              const podId = `${meta.name}-pod-${i}`;
              const status = (doc.spec?.template?.spec?.containers || []).some((c: any) => c.image && c.image.includes('nonexistent-image')) ? 'Error' : 'Running';
              pods.push({ id: podId, name: `${meta.name}-${i}`, namespace: ns, status, labels: templateLabels, restarts: 0, startTime: new Date().toISOString() });
            }
          }

          if (kind === 'Pod') {
            pods.push({ id: meta.name, name: meta.name, namespace: ns, status: doc.status?.phase || 'Running', labels: meta.labels || {}, restarts: doc.status?.containerStatuses?.reduce((s: number, c: any) => s + (c.restartCount||0), 0) || 0 });
          }

          if (kind === 'Namespace') {
            namespaces.add(meta.name);
          }

          if (kind === 'RoleBinding' || kind === 'ClusterRoleBinding') {
            rbac.push({ id: meta.name, name: meta.name, namespace: ns, role: doc.roleRef?.name, subjects: doc.subjects || [] });
          }
        });

        const nsArray = Array.from(namespaces.values());
        const totalPods = pods.length;
        const healthyPods = pods.filter(p => p.status === 'Running' || p.status === 'Succeeded').length;

        return {
          clusterName: kc.getCurrentContext(),
          namespaces: nsArray,
          pods,
          services,
          dependencies: services.map(svc => {
            if (!svc.selector || Object.keys(svc.selector).length === 0) return null;
            const matched = pods.filter(p => p.namespace === svc.namespace && Object.entries(svc.selector).every(([k,v]) => p.labels?.[k] === v));
            return { service: svc.name, namespace: svc.namespace, podCount: matched.length, podIds: matched.map((p: any) => p.id) };
          }).filter(Boolean),
          rbac,
          stats: { totalPods, healthyPods, healthScore: totalPods > 0 ? (healthyPods / totalPods) * 100 : 100, errorRate: totalPods > 0 ? ((totalPods - healthyPods)/totalPods)*100 : 0 },
          timestamp: new Date().toISOString()
        };
      };

      const manifestsDiscovery = manifests && manifests.length > 0 ? buildDiscoveryFromManifests(manifests) : null;
      console.log("Manifests discovery built:", manifestsDiscovery ? { namespaces: manifestsDiscovery.namespaces, podCount: manifestsDiscovery.pods.length, serviceCount: manifestsDiscovery.services.length } : null);

      // Attempt an initial discovery to return immediate data to the client
      (async () => {
        try {
          const discovery = await fetchDiscovery();
          console.log("Live discovery succeeded, returning live data");
          // prefer live discovery but include manifestsDiscovery as fallback/preview
          res.json({ success: true, context: kc.getCurrentContext(), discovery: discovery || manifestsDiscovery, discoverySource: 'live', manifestsDiscovery: manifestsDiscovery });
        } catch (err: any) {
          // If discovery fails (e.g., cluster unreachable), return manifests discovery if available
          console.warn('Initial discovery failed:', err?.message || err);
          console.log("Returning manifests discovery. Manifest Discovery data:", manifestsDiscovery ? { namespaces: manifestsDiscovery.namespaces, podCount: manifestsDiscovery.pods.length, serviceCount: manifestsDiscovery.services.length } : null);
          res.json({ success: true, context: kc.getCurrentContext(), discovery: manifestsDiscovery, discoverySource: manifestsDiscovery ? 'manifests' : 'none', discoveryError: err?.message || String(err) });
        }
      })();
    } catch (err: any) {
      console.error("K8s Connection Error:", err);
      res.status(400).json({ success: false, error: err.message });
    }
  });

  app.get("/api/k8s/discovery", async (req, res) => {
    if (!k8sApi || !kubeConfig) {
      return res.status(400).json({ error: "No K8s cluster connected" });
    }

    try {
      const [nsRes, podRes, svcRes, rbacRes]: any = await Promise.all([
        k8sApi.listNamespace(),
        k8sApi.listPodForAllNamespaces(),
        k8sApi.listServiceForAllNamespaces(),
        kubeConfig.makeApiClient(k8s.RbacAuthorizationV1Api).listRoleBindingForAllNamespaces()
      ]);

      // Discovery & Dependency Mapping Logic
      const namespaces = (nsRes.items || nsRes.body?.items || []).map((n: any) => n.metadata?.name);
      
      const pods = (podRes.items || podRes.body?.items || []).map((p: any) => ({
        id: p.metadata?.uid,
        name: p.metadata?.name,
        namespace: p.metadata?.namespace,
        status: p.status?.phase,
        ip: p.status?.podIP,
        containerCount: p.spec?.containers.length,
        startTime: p.status?.startTime,
        restarts: p.status?.containerStatuses?.reduce((sum: number, s: any) => sum + s.restartCount, 0) || 0,
        labels: p.metadata?.labels || {},
      }));

      const services = (svcRes.items || svcRes.body?.items || []).map((s: any) => ({
        id: s.metadata?.uid,
        name: s.metadata?.name,
        namespace: s.metadata?.namespace,
        type: s.spec?.type,
        clusterIP: s.spec?.clusterIP,
        selector: s.spec?.selector || {},
        ports: s.spec?.ports?.map((p: any) => ({ port: p.port, targetPort: p.targetPort })),
      }));

      const rbac = (rbacRes.items || rbacRes.body?.items || []).map((r: any) => ({
        id: r.metadata?.uid,
        name: r.metadata?.name,
        namespace: r.metadata?.namespace,
        role: r.roleRef.name,
        subjects: r.subjects?.map((s: any) => ({ name: s.name, kind: s.kind })),
      }));

      // Basic Dependency Mapping: Link services to pods via selectors
      const dependencies = services.map((svc: any) => {
        if (!svc.selector || Object.keys(svc.selector).length === 0) return null;
        
        const matchedPods = pods.filter((p: any) => {
          if (p.namespace !== svc.namespace) return false;
          return Object.entries(svc.selector).every(([key, value]) => p.labels[key] === value);
        });

        return {
          service: svc.name,
          namespace: svc.namespace,
          podCount: matchedPods.length,
          podIds: matchedPods.map((p: any) => p.id)
        };
      }).filter(Boolean);

      // Global Stats
      const totalPods = pods.length;
      const healthyPods = pods.filter((p: any) => p.status === 'Running' || p.status === 'Succeeded').length;
      const healthScore = totalPods > 0 ? (healthyPods / totalPods) * 100 : 100;

      res.json({
        clusterName: kubeConfig?.getCurrentContext(),
        namespaces,
        pods,
        services,
        dependencies,
        rbac,
        stats: {
          totalPods,
          healthyPods,
          healthScore,
          errorRate: totalPods > 0 ? ((totalPods - healthyPods) / totalPods) * 100 : 0
        },
        timestamp: new Date().toISOString()
      });
    } catch (err: any) {
      console.error("Discovery Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  // Optional: Real-time Discovery of Metrics (if metrics-server is active)
  app.get("/api/k8s/metrics", async (req, res) => {
    if (!k8sMetricsApi) return res.status(400).json({ error: "No K8s connected" });
    
    try {
      const topPods: any = await (k8sMetricsApi as any).listClusterCustomObject({
        group: 'metrics.k8s.io', 
        version: 'v1beta1', 
        plural: 'pods'
      });
      const items = topPods.items || topPods.body?.items || [];
      const podMetrics = items.map((m: any) => ({
        name: m.metadata.name,
        namespace: m.metadata.namespace,
        cpu: m.containers.reduce((acc: number, c: any) => acc + parseInt(c.usage.cpu.replace('n', '') || '0'), 0),
        memory: m.containers.reduce((acc: number, c: any) => acc + parseInt(c.usage.memory.replace('Ki', '') || '0'), 0),
      }));
      res.json(podMetrics);
    } catch (err) {
      // Fallback for demo if metrics-server is missing
      res.status(200).json({ warning: "Metrics-server not found. Using simulated metrics.", mock: true });
    }
  });

  app.get("/api/k8s/events", async (req, res) => {
    if (!k8sApi) return res.status(400).json({ error: "No K8s connected" });
    try {
      const eventsRes: any = await k8sApi.listEventForAllNamespaces();
      const items = eventsRes.items || eventsRes.body?.items || [];
      const events = items.slice(-20).map((e: any) => ({
        time: new Date(e.lastTimestamp || e.eventTime || Date.now()).toLocaleTimeString([], { hour12: false }),
        level: e.type === 'Warning' ? 'WARN' : 'INFO',
        msg: `${e.involvedObject?.kind}/${e.involvedObject?.name}: ${e.message}`,
        color: e.type === 'Warning' ? 'text-rose-400' : 'text-emerald-400'
      }));
      res.json(events);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Server-Sent Events stream for real-time updates (discovery, events, metrics)
  app.get('/api/k8s/stream', async (req, res) => {
    if (!kubeConfig || !k8sApi) return res.status(400).json({ error: 'No K8s connected' });

    // Set SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let closed = false;

    // Helper to send SSE messages
    const send = (event: string, data: any) => {
      try {
        res.write(`event: ${event}\n`);
        res.write(`data: ${JSON.stringify(data)}\n\n`);
      } catch (e) {
        // ignore
      }
    };

    // Initial push of discovery
    const pushDiscovery = async () => {
      try {
        const discRes = await fetchDiscovery();
        send('discovery', discRes);
      } catch (e) {
        console.error('SSE discovery error', e);
      }
    };

    // simple polling loop for metrics/discovery/events
    const interval = setInterval(async () => {
      if (closed) return;
      try {
        const eventsRes: any = await k8sApi!.listEventForAllNamespaces();
        const evts = (eventsRes.items || eventsRes.body?.items || []).slice(-20).map((e: any) => ({
          time: new Date(e.lastTimestamp || e.eventTime || Date.now()).toLocaleTimeString([], { hour12: false }),
          level: e.type === 'Warning' ? 'WARN' : 'INFO',
          msg: `${e.involvedObject?.kind}/${e.involvedObject?.name}: ${e.message}`,
          color: e.type === 'Warning' ? 'text-rose-400' : 'text-emerald-400'
        }));

        send('events', evts);

        // discovery and metrics
        const discRes = await fetchDiscovery();
        send('discovery', discRes);

        if (k8sMetricsApi) {
          try {
            const topPods: any = await (k8sMetricsApi as any).listClusterCustomObject({ group: 'metrics.k8s.io', version: 'v1beta1', plural: 'pods' });
            send('metrics', { items: topPods.items || topPods.body?.items || [] });
          } catch (e) {
            // ignore metrics errors
          }
        }
      } catch (err) {
        console.error('SSE poll error', err);
      }
    }, 3000);

    // push initial discovery immediately
    pushDiscovery();

    // cleanup on client disconnect
    req.on('close', () => {
      closed = true;
      clearInterval(interval);
    });
  });

  // helper function to reuse discovery logic
  async function fetchDiscovery() {
    const [nsRes, podRes, svcRes, rbacRes]: any = await Promise.all([
      k8sApi!.listNamespace(),
      k8sApi!.listPodForAllNamespaces(),
      k8sApi!.listServiceForAllNamespaces(),
      kubeConfig!.makeApiClient(k8s.RbacAuthorizationV1Api).listRoleBindingForAllNamespaces()
    ]);

    const namespaces = (nsRes.items || nsRes.body?.items || []).map((n: any) => n.metadata?.name);
    const pods = (podRes.items || podRes.body?.items || []).map((p: any) => ({
      id: p.metadata?.uid,
      name: p.metadata?.name,
      namespace: p.metadata?.namespace,
      status: p.status?.phase,
      ip: p.status?.podIP,
      containerCount: p.spec?.containers.length,
      startTime: p.status?.startTime,
      restarts: p.status?.containerStatuses?.reduce((sum: number, s: any) => sum + s.restartCount, 0) || 0,
      labels: p.metadata?.labels || {},
    }));

    const services = (svcRes.items || svcRes.body?.items || []).map((s: any) => ({
      id: s.metadata?.uid,
      name: s.metadata?.name,
      namespace: s.metadata?.namespace,
      type: s.spec?.type,
      clusterIP: s.spec?.clusterIP,
      selector: s.spec?.selector || {},
      ports: s.spec?.ports?.map((p: any) => ({ port: p.port, targetPort: p.targetPort })),
    }));

    const rbac = (rbacRes.items || rbacRes.body?.items || []).map((r: any) => ({
      id: r.metadata?.uid,
      name: r.metadata?.name,
      namespace: r.metadata?.namespace,
      role: r.roleRef.name,
      subjects: r.subjects?.map((s: any) => ({ name: s.name, kind: s.kind })),
    }));

    // Map dependencies
    const dependencies = services.map((svc: any) => {
      if (!svc.selector || Object.keys(svc.selector).length === 0) return null;
      const matchedPods = pods.filter((p: any) => {
        if (p.namespace !== svc.namespace) return false;
        return Object.entries(svc.selector).every(([key, value]) => p.labels[key] === value);
      });
      return { service: svc.name, namespace: svc.namespace, podCount: matchedPods.length, podIds: matchedPods.map((p: any) => p.id) };
    }).filter(Boolean);

    const totalPods = pods.length;
    const healthyPods = pods.filter((p: any) => p.status === 'Running' || p.status === 'Succeeded').length;

    return {
      clusterName: kubeConfig?.getCurrentContext(),
      namespaces,
      pods,
      services,
      dependencies,
      rbac,
      stats: { totalPods, healthyPods, healthScore: totalPods > 0 ? (healthyPods / totalPods) * 100 : 100, errorRate: totalPods > 0 ? ((totalPods - healthyPods) / totalPods) * 100 : 0 },
      timestamp: new Date().toISOString()
    };
  }

  // --- EXISTING ROUTES (modified to be aware of K8s state) ---

  // API Route for K8s Insights
  app.post("/api/insights", async (req, res) => {
    try {
      const { serviceData } = req.body;
      const prompt = `
        You are a Kubernetes SRE Assistant. 
        Analyze the following service telemetry and provide 3 concise bullet points of insight or recommended actions:
        ${JSON.stringify(serviceData, null, 2)}
        Keep it technical and actionable.
      `;

      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt
      });
      res.json({ insights: response.text });
    } catch (error: any) {
      if (error?.status === 429 || error?.message?.includes("429")) {
        console.warn("Gemini Error: Quota exceeded (429). Using simulated insights.");
      } else {
        console.error("Gemini Error:", error.message || error);
      }
      res.json({ insights: "⚠️ **Quota Exceeded:** The AI assistant is currently rate-limited. (Simulated Insights: - Monitor memory pressure on user-service. - Consider caching DB queries. - Scale up replica count during peak hours.)" });
    }
  });

  // API Route for Cluster AI Analysis (Anomaly Detection & Recommendations)
  app.post("/api/analyze-cluster", async (req, res) => {
    try {
      const { clusterState } = req.body;
      const prompt = `
        You are an advanced Multi-Agent Kubernetes AI Framework. You operate the following agents:
        - CPU Agent, Memory Agent, Network Agent, Log Analysis Agent, PVC/Storage Agent, Dependency Correlation Agent, and Recommendation Agent.
        
        Analyze the following global cluster state to detect:
        1. CPU spikes
        2. Memory leaks
        3. Cascading failures
        4. Abnormal restart behavior
        5. Storage/PVC stress
        
        Cluster State:
        ${JSON.stringify(clusterState, null, 2)}
        
        Respond ONLY with a JSON object strictly following this structure:
        {
          "anomalies": [
            { "type": "cpu" | "memory" | "network" | "restart" | "storage", "service": "service-name", "description": "Details about the anomaly", "severity": "high" | "medium" | "low" }
          ],
          "dependencies": [
            { "chain": ["serviceA", "serviceB"], "risk": "Description of cascading failure risk or root-cause correlation" }
          ],
          "recommendations": [
            "Actionable optimization or remediation recommendation 1",
            "Actionable optimization or remediation recommendation 2"
          ]
        }
        Provide only valid JSON, without any markdown blocks.
      `;

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt
      });
      // Try to parse the response text
      let jsonResponse;
      try {
        let text = response.text || "{}";
        text = text.replace(/```json/gi, "").replace(/```/gi, "").trim();
        jsonResponse = JSON.parse(text);
      } catch(e) {
        console.error("AI Parse Error:", e);
        // Fallback mock if parse fails
        jsonResponse = {
           anomalies: [],
           dependencies: [],
           recommendations: ["Failed to parse AI response. Ensure metrics are valid."]
        };
      }
      res.json(jsonResponse);
    } catch (error: any) {
      if (error?.status === 429 || error?.message?.includes("429")) {
        console.warn("Gemini Analyze Error: Quota exceeded (429). Generating mock anomalies.");
      } else {
        console.error("Gemini Analyze Error:", error.message || error);
      }
      res.json({
        anomalies: [
          { type: "network", service: "payment-service", description: "Simulated anomaly due to AI quota exhaustion.", severity: "high" }
        ],
        dependencies: [
          { chain: ["payment-service", "user-service"], risk: "Potential cascading failure (Mocked Data: AI quota reached)." }
        ],
        recommendations: [
          "Wait 1 minute before requesting another analysis as the free tier limit was reached.",
          "Check payment-service for upstream connectivity issues."
        ]
      });
    }
  });

  // API Route for NLP Queries
  app.post("/api/query", async (req, res) => {
    try {
      const { query, clusterState } = req.body;
      const prompt = `
        You are an expert Kubernetes SRE resolving user queries.
        Current Cluster State:
        ${JSON.stringify(clusterState, null, 2)}
        
        User Query: "${query}"
        
        Analyze the cluster state to answer the user's query intelligently. Keep the response technical, direct, and under 5 sentences. Use markdown for code or service names.
      `;

      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt
      });
      
      res.json({ answer: response.text });
    } catch (error: any) {
      if (error?.status === 429 || error?.message?.includes("429")) {
        console.warn("Gemini Query Error: Quota exceeded (429). Generating mock answer.");
      } else {
        console.error("Gemini Query Error:", error.message || error);
      }
      res.json({ answer: "⚠️ **Quota Exceeded:** The AI assistant is currently rate-limited. Please wait a minute before sending another query." });
    }
  });

  // Global metric store for simulation
  let historicalMetrics: any = null;
  let lastMetricGenTime = 0;

  const generateData = (base: number, variance: number, dataPoints = 24) => {
    const data = [];
    const now = new Date().getTime();
    let currentVal = base;
    for (let i = dataPoints; i >= 0; i--) {
      const time = new Date(now - i * 5 * 60000); // Every 5 minutes
      currentVal = Math.max(0, currentVal + (Math.random() * variance * 0.4 - variance * 0.2));
      data.push({
        timestamp: time.toISOString(),
        value: currentVal
      });
    }
    return data;
  };

  const initMetrics = () => ({
    cpu: generateData(65, 20),
    memory: generateData(50, 15),
    network: generateData(1200, 400),
    restarts: generateData(0.5, 0.5),
    storage: generateData(45, 5),
    diskIO: generateData(300, 150)
  });

  const stepMetrics = (metrics: any) => {
    const now = new Date().toISOString();
    const updateMetric = (metricArray: any[], base: number, variance: number) => {
      const lastVal = metricArray[metricArray.length - 1].value;
      // Drift back towards base slightly to avoid getting stuck at 100 after chaos
      const drift = (base - lastVal) * 0.2; 
      const newVal = Math.max(0, lastVal + drift + (Math.random() * variance * 0.4 - variance * 0.2));
      return [...metricArray.slice(1), { timestamp: now, value: newVal }];
    };

    return {
      cpu: updateMetric(metrics.cpu, 65, 20),
      memory: updateMetric(metrics.memory, 50, 15),
      network: updateMetric(metrics.network, 1200, 400),
      restarts: updateMetric(metrics.restarts, 0.5, 0.5),
      storage: updateMetric(metrics.storage, 45, 5),
      diskIO: updateMetric(metrics.diskIO, 300, 150)
    };
  };

  app.post("/api/chaos", (req, res) => {
    if (!historicalMetrics) {
      historicalMetrics = initMetrics();
    }
    const now = new Date().toISOString();
    
    // Add chaos spike
    historicalMetrics.cpu = [...historicalMetrics.cpu.slice(1), { timestamp: now, value: 99.5 }];
    historicalMetrics.memory = [...historicalMetrics.memory.slice(1), { timestamp: now, value: 92.0 }];
    historicalMetrics.restarts = [...historicalMetrics.restarts.slice(1), { timestamp: now, value: 12 }];
    historicalMetrics.network = [...historicalMetrics.network.slice(1), { timestamp: now, value: 4500 }];
    
    lastMetricGenTime = Date.now(); // reset timer
    res.json({ success: true });
  });

  app.post("/api/remediate", (req, res) => {
    if (!historicalMetrics) {
      historicalMetrics = initMetrics();
    }
    const now = new Date().toISOString();
    
    // Force back to normal immediately
    historicalMetrics.cpu = [...historicalMetrics.cpu.slice(1), { timestamp: now, value: 65 }];
    historicalMetrics.memory = [...historicalMetrics.memory.slice(1), { timestamp: now, value: 50 }];
    historicalMetrics.restarts = [...historicalMetrics.restarts.slice(1), { timestamp: now, value: 0 }];
    historicalMetrics.network = [...historicalMetrics.network.slice(1), { timestamp: now, value: 1200 }];
    
    lastMetricGenTime = Date.now(); // reset timer
    res.json({ success: true });
  });

  // API Route for Historical Metrics
  app.get("/api/metrics/history", (req, res) => {
    const now = Date.now();
    if (!historicalMetrics) {
      historicalMetrics = initMetrics();
      lastMetricGenTime = now;
    } else if (now - lastMetricGenTime > 2000) {
      historicalMetrics = stepMetrics(historicalMetrics);
      lastMetricGenTime = now;
    }
    res.json(historicalMetrics);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
