import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Activity, Box, Cloud, Cpu, Database, Layout, Layers, Network, ShieldCheck, Terminal, Zap, Menu, ChevronDown, Info, RefreshCw, AlertCircle, HardDrive, Bot, Sparkles, ServerCrash, Search, ArrowRight } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, AreaChart, Area } from 'recharts';
import { MOCK_SERVICES, MOCK_NAMESPACES, MOCK_RBAC_POLICIES } from './mockData';
import { K8sService, Namespace, Pod, TrafficEvent, HistoricalMetrics, RBACPolicy } from './types';

// Constants for Visualizer
const CANVAS_WIDTH = 800;
const CANVAS_HEIGHT = 500;

const SERVICE_POSITIONS: Record<string, { x: number, y: number }> = {
  'svc-frontend': { x: 100, y: 250 },
  'svc-auth': { x: 300, y: 150 },
  'svc-payment': { x: 300, y: 350 },
  'svc-db': { x: 550, y: 350 },
  'svc-analytics': { x: 550, y: 150 },
  'svc-frontend-staging': { x: 100, y: 250 },
  'svc-prom-monitoring': { x: 100, y: 150 },
};

export default function App() {
  const [selectedNamespace, setSelectedNamespace] = useState<Namespace>(MOCK_NAMESPACES[0]);
  const [services, setServices] = useState<K8sService[]>(MOCK_SERVICES);
  const filteredServices = services.filter(s => s.namespace === selectedNamespace.name);
  // If no services in the selected namespace (e.g., 'default'), fall back to showing any discovered services so mesh is visible
  const displayServices = filteredServices.length > 0 ? filteredServices : (services.length > 0 ? services : []);
  const [activeService, setActiveService] = useState<K8sService | null>(null);
  const [traffic, setTraffic] = useState<TrafficEvent[]>([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [activeTab, setActiveTab] = useState('Cluster Health');
  const [namespaces, setNamespaces] = useState<Namespace[]>(MOCK_NAMESPACES);
  const [rbacPolicies, setRbacPolicies] = useState<RBACPolicy[]>(MOCK_RBAC_POLICIES);

  const [globalStats, setGlobalStats] = useState({
    latency: 48,
    errorRate: 0.02,
    traffic: 2400
  });

  // K8s Connection State
  const [isK8sConnected, setIsK8sConnected] = useState(false);
  const [kubeContext, setKubeContext] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [liveData, setLiveData] = useState<any>(null);
  const [clusterEvents, setClusterEvents] = useState<any[]>([]);

  const fetchK8sEvents = async () => {
    if (!isK8sConnected) return;
    try {
      const res = await fetch('/api/k8s/events');
      if (res.ok) {
        const data = await res.json();
        setClusterEvents(data);
      }
    } catch (err) {
      console.error("Events Fetch Error:", err);
    }
  };

  const fetchK8sDiscovery = async () => {
    try {
      const res = await fetch('/api/k8s/discovery');
      if (res.ok) {
        const data = await res.json();
        setLiveData(data);
        (window as any)._liveDiscovery = data; // For components to access
        
        // Map live data to application state
        if (data.namespaces && data.namespaces.length > 0) {
           const mappedNamespaces: Namespace[] = data.namespaces.map((name: string, i: number) => ({
             id: `ns-${i}`,
             name: name,
             color: 'text-indigo-600',
             isLive: true
           }));
           setNamespaces(mappedNamespaces);
           
           // If current selection is mock or not in mapped, select first real namespace
           const isCurrentMock = MOCK_NAMESPACES.some(m => m.name === selectedNamespace.name);
           if (isCurrentMock || !data.namespaces.includes(selectedNamespace.name)) {
             setSelectedNamespace(mappedNamespaces[0]);
           }

           // Conversion logic: real K8s resources -> our UI types
           const mappedServices: K8sService[] = data.services.map((s: any) => ({
             id: s.id || s.name,
             name: s.name,
             namespace: s.namespace,
             type: s.type,
             pods: data.pods.filter((p: any) => p.namespace === s.namespace && (
               !s.selector || Object.keys(s.selector).length === 0 || 
               Object.entries(s.selector).every(([k, v]) => p.labels[k] === v)
             )).map((p: any) => ({
               id: p.id || p.name,
               name: p.name,
               status: p.status === 'Running' || p.status === 'Succeeded' ? 'Running' : (p.status === 'Pending' ? 'Pending' : 'Error'),
               restarts: p.restarts,
               cpu: Math.random() * 50, // Real metrics would go here if available
               memory: Math.random() * 50,
               storage: Math.random() * 30,
               node: 'k8s-node'
             })),
             labels: s.selector
           }));
           setServices(mappedServices);

           // Global Stats
           if (data.stats) {
             setGlobalStats(prev => ({
               ...prev,
               errorRate: data.stats.errorRate,
               // Keep traffic/latency simulated or partially scaled
               traffic: data.stats.totalPods * 250 
             }));
           }

           // RBAC Mapping
           if (data.rbac) {
             const mappedRbac: RBACPolicy[] = data.rbac.map((r: any) => ({
                id: r.id,
                name: r.name,
                role: r.role,
                subject: r.subjects?.[0]?.name || 'unknown',
                type: r.subjects?.[0]?.kind || 'User',
                namespace: r.namespace || 'all',
                permissions: ['*'] // Simplified for now
             }));
             setRbacPolicies(mappedRbac);
           }
        }
      }
    } catch (err) {
      console.error("Discovery Fetch Error:", err);
    }
  };

  const [connectError, setConnectError] = useState<string | null>(null);

  const handleConnectK8s = async (yaml: string) => {
    setIsConnecting(true);
    setConnectError(null);
    try {
      const res = await fetch('/api/k8s/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ yamlConfig: yaml })
      });
      const data = await res.json();
      console.log("K8s Connect Response:", data);
      if (data.success) {
        setIsK8sConnected(true);
        setKubeContext(data.context);
        // If server returned an initial discovery payload, use it immediately
        if (data.discovery) {
          const d = data.discovery;
          if (d.namespaces && d.namespaces.length > 0) {
            const mappedNamespaces: Namespace[] = d.namespaces.map((name: string, i: number) => ({ id: `ns-${i}`, name, color: 'text-indigo-600', isLive: true }));
            setNamespaces(mappedNamespaces);
            // prefer a non-default namespace if available so the mesh is populated
            const preferred = mappedNamespaces.find(n => n.name && n.name !== 'default') || mappedNamespaces[0];
            setSelectedNamespace(preferred);
          }

          if (d.services) {
            const mappedServices: K8sService[] = d.services.map((s: any) => ({
              id: s.id || s.name,
              name: s.name,
              namespace: s.namespace,
              type: s.type,
              pods: (d.pods || []).filter((p: any) => p.namespace === s.namespace && (
                !s.selector || Object.keys(s.selector).length === 0 || Object.entries(s.selector).every(([k, v]) => p.labels[k] === v)
              )).map((p: any) => ({
                id: p.id || p.name,
                name: p.name,
                status: p.status === 'Running' || p.status === 'Succeeded' ? 'Running' : (p.status === 'Pending' ? 'Pending' : 'Error'),
                restarts: p.restarts,
                cpu: Math.random() * 50,
                memory: Math.random() * 50,
                storage: Math.random() * 30,
                node: 'k8s-node'
              })),
              labels: s.selector
            }));
            setServices(mappedServices);
          }

          if (d.rbac) {
            const mappedRbac: RBACPolicy[] = d.rbac.map((r: any) => ({ id: r.id, name: r.name, role: r.role, subject: r.subjects?.[0]?.name || 'unknown', type: r.subjects?.[0]?.kind || 'User', namespace: r.namespace || 'all', permissions: ['*'] }));
            setRbacPolicies(mappedRbac);
          }

          if (d.stats) {
            setGlobalStats(prev => ({ ...prev, errorRate: d.stats.errorRate, traffic: (d.stats.totalPods || 0) * 250 }));
          }
        } else {
          // fallback to pull-based discovery if no payload was returned
          fetchK8sDiscovery();
        }
      } else {
        setConnectError(data.error || "Connection Failed");
      }
    } catch (err: any) {
      setConnectError(err.message || "Error connecting to cluster");
    } finally {
      setIsConnecting(false);
    }
  };

  // Simulate Traffic (Mock only if not connected or as overlay)
  useEffect(() => {
    if (isK8sConnected) {
       const interval = setInterval(() => {
          fetchK8sDiscovery();
          fetchK8sEvents();
       }, 10000); // Poll real cluster every 10s
       fetchK8sEvents(); // Initial fetch
       return () => clearInterval(interval);
    }

    // If connected, also open an SSE stream for near real-time updates
  }, [isK8sConnected]);

  useEffect(() => {
    if (!isK8sConnected) return;

    const es = new EventSource('/api/k8s/stream');

    const handleDiscovery = (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.namespaces) {
          const mappedNamespaces: Namespace[] = data.namespaces.map((name: string, i: number) => ({ id: `ns-${i}`, name, color: 'text-indigo-600', isLive: true }));
          setNamespaces(mappedNamespaces);
          const isCurrentMock = MOCK_NAMESPACES.some(m => m.name === selectedNamespace.name);
          if (isCurrentMock || !data.namespaces.includes(selectedNamespace.name)) {
            setSelectedNamespace(mappedNamespaces[0]);
          }
        }

        if (data.services) {
          const mappedServices: K8sService[] = data.services.map((s: any) => ({
            id: s.id || s.name,
            name: s.name,
            namespace: s.namespace,
            type: s.type,
            pods: (data.pods || []).filter((p: any) => p.namespace === s.namespace && (
              !s.selector || Object.keys(s.selector).length === 0 || Object.entries(s.selector).every(([k, v]) => p.labels[k] === v)
            )).map((p: any) => ({
              id: p.id || p.name,
              name: p.name,
              status: p.status === 'Running' || p.status === 'Succeeded' ? 'Running' : (p.status === 'Pending' ? 'Pending' : 'Error'),
              restarts: p.restarts,
              cpu: Math.random() * 50,
              memory: Math.random() * 50,
              storage: Math.random() * 30,
              node: 'k8s-node'
            })),
            labels: s.selector
          }));
          setServices(mappedServices);
        }

        if (data.rbac) {
          const mappedRbac: RBACPolicy[] = data.rbac.map((r: any) => ({ id: r.id, name: r.name, role: r.role, subject: r.subjects?.[0]?.name || 'unknown', type: r.subjects?.[0]?.kind || 'User', namespace: r.namespace || 'all', permissions: ['*'] }));
          setRbacPolicies(mappedRbac);
        }

        if (data.stats) {
          setGlobalStats(prev => ({ ...prev, errorRate: data.stats.errorRate, traffic: (data.stats.totalPods || 0) * 250 }));
        }
      } catch (err) {
        console.error('SSE discovery parse error', err);
      }
    };

    const handleEvents = (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data);
        setClusterEvents(data);
      } catch (err) {
        console.error('SSE events parse error', err);
      }
    };

    const handleMetrics = (ev: MessageEvent) => {
      // metrics can be used to enrich service/pod metrics later
      // We're not using it directly now, but keep for extension
      // const data = JSON.parse(ev.data);
    };

    es.addEventListener('discovery', handleDiscovery as any);
    es.addEventListener('events', handleEvents as any);
    es.addEventListener('metrics', handleMetrics as any);

    es.onerror = (e) => {
      console.warn('SSE error', e);
      // if the connection is closed, the browser will attempt to reconnect automatically
    };

    return () => {
      es.close();
    };
  }, [isK8sConnected]);

  useEffect(() => {
    // Traffic simulation (runs regardless of SSE; adapts when connected)
    
    const interval = setInterval(() => {
      // Dynamic Traffic Generation
      let sources: string[] = [];
      let targets: string[] = [];

      if (isK8sConnected && filteredServices.length > 0) {
        sources = filteredServices.map(s => s.id || s.name);
        targets = [...sources];
      } else {
        sources = ['svc-frontend', 'svc-auth', 'svc-payment'];
        targets = ['svc-auth', 'svc-payment', 'svc-db', 'svc-analytics'];
      }
      
      if (sources.length === 0 || targets.length === 0) return;

      const newEvent: TrafficEvent = {
        id: Math.random().toString(),
        sourceId: sources[Math.floor(Math.random() * sources.length)],
        targetId: targets[Math.floor(Math.random() * targets.length)],
        type: Math.random() > 0.2 ? 'request' : 'response',
        status: Math.random() > 0.1 ? 'success' : 'error',
        timestamp: new Date().toISOString(),
      };

      setTraffic(prev => [...prev.slice(-15), newEvent]);
    }, 1500);

    return () => clearInterval(interval);
  }, [isK8sConnected]);

  // Update Stats Simulation
  useEffect(() => {
    const interval = setInterval(() => {
      setServices(prev => prev.map(svc => ({
        ...svc,
        pods: svc.pods.map(pod => ({
          ...pod,
          cpu: pod.status === 'CrashLoopBackOff' || pod.status === 'Error' ? Math.min(100, pod.cpu + (Math.random() * 5)) : Math.max(10, Math.min(95, pod.cpu + (Math.random() * 10 - 5))),
          memory: Math.max(20, Math.min(90, pod.memory + (Math.random() * 4 - 2))),
          storage: Math.max(5, Math.min(99, (pod.storage || 50) + (Math.random() * 2 - 1))),
          restarts: pod.status === 'CrashLoopBackOff' ? pod.restarts + 1 : pod.restarts,
        }))
      })));
      setGlobalStats(prev => ({
        latency: Math.max(20, Math.min(200, prev.latency + (Math.random() * 10 - 5))),
        errorRate: Math.max(0.01, Math.min(5.0, prev.errorRate + (Math.random() * 0.02 - 0.01))),
        traffic: Math.max(1000, Math.min(10000, prev.traffic + (Math.random() * 200 - 100)))
      }));
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 font-sans selection:bg-indigo-500 selection:text-white overflow-hidden">
      {/* Visual background grid */}
      <div className="absolute inset-0 opacity-10 pointer-events-none" 
           style={{ backgroundImage: 'radial-gradient(circle, #0f172a 1px, transparent 1px)', backgroundSize: '32px 32px' }} />

      {/* Sidebar */}
      <motion.aside 
        initial={false}
        animate={{ width: isSidebarOpen ? 280 : 0, opacity: isSidebarOpen ? 1 : 0 }}
        className="relative bg-white border-r border-slate-200 z-20 overflow-hidden"
      >
        <div className="p-6 h-full flex flex-col w-[280px]">
          <div className="flex items-center gap-3 mb-10">
            <div className="w-8 h-8 bg-indigo-600 rounded flex items-center justify-center shadow-sm">
              <Layers className="text-white w-5 h-5" />
            </div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900">PODWISE AI</h1>
          </div>

          <div className="space-y-6">
            <div>
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mb-3 px-2">Namespaces</p>
              {namespaces.map(ns => (
                <button
                  key={ns.id}
                  onClick={() => setSelectedNamespace(ns)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md transition-all text-sm ${
                    selectedNamespace.name === ns.name ? 'bg-indigo-50 text-indigo-700 border border-indigo-100 font-medium shadow-sm' : 'text-slate-600 hover:bg-slate-50 border border-transparent'
                  }`}
                >
                  <Cloud className="w-4 h-4" />
                  {ns.name}
                  {selectedNamespace.name === ns.name && (
                    <motion.div layoutId="active-ns" className="ml-auto w-1.5 h-1.5 rounded-full bg-indigo-600" />
                  )}
                </button>
              ))}
            </div>

            <div className="pt-6 border-t border-slate-100">
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mb-3 px-2">Components</p>
              <nav className="space-y-1">
                <NavItem icon={Activity} label="Cluster Health" active={activeTab === 'Cluster Health'} onClick={() => setActiveTab('Cluster Health')} />
                <NavItem icon={Box} label="Metrics Dashboard" active={activeTab === 'Metrics Dashboard'} onClick={() => setActiveTab('Metrics Dashboard')} />
                <NavItem icon={Bot} label="AI Investigator" active={activeTab === 'AI Investigator'} onClick={() => setActiveTab('AI Investigator')} />
                <NavItem icon={Terminal} label="Logs & Events" active={activeTab === 'Logs & Events'} onClick={() => setActiveTab('Logs & Events')} />
                <NavItem icon={ShieldCheck} label="RBAC Policy" active={activeTab === 'RBAC Policy'} onClick={() => setActiveTab('RBAC Policy')} />
              </nav>

              <div className="pt-6 mt-6 border-t border-slate-100">
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mb-3 px-2">Platform</p>
                <nav className="space-y-1">
                  <NavItem icon={Layout} label="Documentation" active={activeTab === 'Documentation'} onClick={() => setActiveTab('Documentation')} />
                  <button 
                    onClick={() => setShowConnectModal(true)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md transition-all text-sm ${
                      isK8sConnected ? 'text-emerald-600 hover:bg-emerald-50' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Network className={`w-4 h-4 ${isK8sConnected ? 'text-emerald-500' : 'text-slate-400'}`} />
                    {isK8sConnected ? 'Connected' : 'Connect Cluster'}
                  </button>
                </nav>
              </div>
            </div>
          </div>

          <div className="mt-auto px-2">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] text-slate-500 font-bold uppercase">Cluster Status</span>
                <span className="flex items-center gap-1.5 text-[10px] text-indigo-600 font-bold uppercase">
                  <div className="w-1 h-1 rounded-full bg-indigo-600 animate-pulse" />
                  Optimal
                </span>
              </div>
              <div className="h-1 bg-slate-200 rounded-full overflow-hidden">
                <motion.div 
                  initial={{ width: 0 }}
                  animate={{ width: '82%' }}
                  className="h-full bg-indigo-600" 
                />
              </div>
              <p className="text-[10px] text-slate-500 mt-2">Node Capacity: 82%</p>
            </div>
          </div>
        </div>
      </motion.aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col relative overflow-hidden">
        {/* Header */}
        <header className="h-16 bg-slate-900 flex items-center justify-between px-8 z-10 shrink-0 shadow-md">
          <div className="flex items-center gap-6">
            <button 
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="p-2 hover:bg-slate-800 rounded-md transition-colors"
            >
              <Menu className="w-5 h-5 text-slate-400 hover:text-white transition-colors" />
            </button>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-slate-400">cluster:</span>
              <span className="text-white border-b border-slate-600 font-semibold pb-0.5">{kubeContext || 'development-us-east'}</span>
              {isK8sConnected && (
                <div className="bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 ml-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Live
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex -space-x-2 mr-2">
               {[1,2,3].map(i => (
                 <div key={i} className="w-6 h-6 rounded-full border-2 border-slate-900 bg-slate-800 flex items-center justify-center text-[8px] overflow-hidden">
                   <img src={`https://i.pravatar.cc/100?u=${i}`} alt="user" />
                 </div>
               ))}
            </div>
            
            <button 
              onClick={() => {
                // Simulate CPU Spike & Errors on Payment Service
                setServices(prev => prev.map(svc => {
                  if (svc.id === 'svc-payment') {
                    return {
                      ...svc,
                      pods: svc.pods.map((p, idx) => ({ ...p, cpu: 99, status: idx === 0 ? 'CrashLoopBackOff' : p.status }))
                    };
                  }
                  return svc;
                }));
                // Call chaos endpoint to update the global metrics graph
                fetch('/api/chaos', { method: 'POST' }).catch(console.error);
                
                // Also update global stats card
                setGlobalStats(prev => ({
                  ...prev,
                  latency: 250,
                  errorRate: 15.5,
                  traffic: 4500
                }));
              }}
              className="bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 border border-rose-500/20 px-4 py-1.5 rounded text-xs font-bold uppercase tracking-wider flex items-center gap-2 transition-all shadow-sm"
            >
              <ServerCrash className="w-4 h-4" />
              Inject Chaos
            </button>

            <button
              onClick={() => {
                setServices(prev => prev.map(svc => ({
                  ...svc,
                  pods: svc.pods.map(p => ({
                    ...p,
                    status: 'Running',
                    cpu: Math.random() * 30 + 10,
                    memory: Math.random() * 40 + 20,
                  }))
                })));
                // Also remediate global stats
                fetch('/api/remediate', { method: 'POST' }).catch(console.error);
                
                // Also update global stats card back to normal
                setGlobalStats(prev => ({
                  ...prev,
                  latency: 48,
                  errorRate: 0.02,
                  traffic: 2400
                }));
              }}
              className="bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 border border-emerald-500/20 px-4 py-1.5 rounded text-xs font-bold uppercase tracking-wider flex items-center gap-2 transition-all shadow-sm"
            >
              <ShieldCheck className="w-4 h-4" />
              Auto-Remediate
            </button>

            <button className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-1.5 rounded text-xs font-medium flex items-center gap-2 transition-all shadow-sm">
              <Zap className="w-4 h-4 fill-current" />
              Deploy New Service
            </button>
          </div>
        </header>

        {/* Dash Grid */}
        <div className="flex-1 overflow-y-auto p-8 space-y-8 no-scrollbar">
          {/* Stats Bar */}
          <div className="grid grid-cols-4 gap-6">
            <StatCard label="Total Pods" value={filteredServices.reduce((acc, svc) => acc + svc.pods.length, 0).toString()} sub={`${filteredServices.reduce((acc, svc) => acc + svc.pods.filter(p => p.status === 'Running').length, 0)} Healthy Pods`} icon={Box} />
            <StatCard label="Avg Latency" value={`${Math.floor(globalStats.latency)}ms`} sub="Within SLA" icon={Activity} trend={globalStats.latency > 100 ? "+12%" : "-5%"} trendColor={globalStats.latency > 100 ? "text-rose-600 font-medium" : "text-emerald-600 font-medium"} />
            <StatCard label="Error Rate" value={`${globalStats.errorRate.toFixed(2)}%`} sub="Global average" icon={AlertCircle} color={globalStats.errorRate > 1.0 ? 'text-rose-600' : 'text-indigo-600'} />
            <StatCard label="Traffic" value={`${Math.floor(globalStats.traffic)}`} sub="Requests / sec" icon={Zap} trend={Math.floor((globalStats.traffic / 2400 - 1) * 100) + "%"} trendColor="text-emerald-600 font-medium"/>
          </div>

          {activeTab === 'Cluster Health' && (
            <div className="grid grid-cols-3 gap-8">
              <div className="col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col h-[600px] shadow-sm">
                <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Network className="w-5 h-5 text-slate-400" />
                    <span className="text-sm font-bold uppercase tracking-widest text-slate-800">Service Mesh Visualization</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5 px-2 py-1 bg-white border border-slate-200 shadow-sm rounded text-[10px] font-medium text-slate-700">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      HTTP/2
                    </div>
                    <div className="flex items-center gap-1.5 px-2 py-1 bg-white border border-slate-200 shadow-sm rounded text-[10px] font-medium text-slate-700">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                      gRPC
                    </div>
                  </div>
                </div>
                
                <div className="flex-1 relative bg-slate-50 border-b border-slate-100 cursor-crosshair overflow-hidden">
                   {/* Visual Lines and Traffic */}
                   <ServiceMesh 
                     services={displayServices} 
                     traffic={traffic} 
                     activeService={activeService}
                     onSelect={setActiveService}
                   />
                </div>

                <div className="p-4 bg-white border-t border-slate-100 flex items-center gap-8 overflow-x-auto no-scrollbar">
                  {filteredServices.map(svc => (
                    <div 
                      key={svc.id} 
                      className={`flex items-center gap-3 px-4 py-2 rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                        activeService?.id === svc.id ? 'bg-indigo-50 border-indigo-200 text-indigo-700 font-medium' : 'border-transparent hover:bg-slate-50 text-slate-700'
                      }`}
                      onClick={() => setActiveService(svc)}
                    >
                      <div className={`w-2 h-2 rounded-full ${svc.pods.every(p => p.status === 'Running') ? 'bg-emerald-500' : 'bg-yellow-500'}`} />
                      <span className="text-xs">{svc.name}</span>
                      <span className="text-[10px] text-slate-500 ml-auto">{svc.pods.length} pods</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Inspect Panel */}
              <AnimatePresence mode="wait">
                {activeService ? (
                  <motion.div 
                    key={activeService.id}
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    className="bg-white border border-slate-200 rounded-xl flex flex-col shadow-sm overflow-hidden"
                  >
                    <ServiceInspector 
                      service={activeService} 
                      onClose={() => setActiveService(null)} 
                    />
                  </motion.div>
                ) : (
                  <div className="bg-white border border-slate-200 rounded-xl flex flex-col items-center justify-center text-slate-500 p-8 text-center italic shadow-sm">
                    <div className="w-12 h-12 rounded-full border border-slate-200 bg-slate-50 flex items-center justify-center mb-4">
                      <Info className="w-6 h-6 text-slate-400" />
                    </div>
                    Select a service from the mesh to inspect live telemetry and pod status.
                  </div>
                )}
              </AnimatePresence>
            </div>
          )}

          {activeTab === 'Metrics Dashboard' && (
            <MetricsDashboard />
          )}

          {activeTab === 'AI Investigator' && (
            <AIInvestigator 
              clusterState={{ services: filteredServices, traffic }} 
              autoRemediate={() => {
                setServices(prev => prev.map(svc => ({
                  ...svc,
                  pods: svc.pods.map(p => ({
                    ...p,
                    status: 'Running',
                    cpu: Math.random() * 30 + 10,
                    memory: Math.random() * 40 + 20,
                  }))
                })));
                
                // Also remediate global stats
                fetch('/api/remediate', { method: 'POST' }).catch(console.error);
                
                // Also update global stats card back to normal
                setGlobalStats(prev => ({
                  ...prev,
                  latency: 48,
                  errorRate: 0.02,
                  traffic: 2400
                }));
              }}
            />
          )}

          {activeTab === 'Documentation' && (
            <DocumentationPlatform />
          )}

          {activeTab === 'RBAC Policy' && (
            <RBACPolicyView policies={rbacPolicies} />
          )}

          {/* New: Global Events Feed */}
          {activeTab === 'Logs & Events' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
              <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Terminal className="w-5 h-5 text-slate-400" />
                  <span className="text-sm font-bold text-slate-800 uppercase tracking-wider">Cluster Events Feed</span>
                </div>
                <span className="text-[10px] text-slate-400 font-bold uppercase">tailing live events</span>
              </div>
              <div className="p-6 font-mono text-[11px] space-y-2 h-[400px] overflow-y-auto no-scrollbar bg-slate-900 rounded-b-xl">
                {isK8sConnected && clusterEvents.length > 0 ? (
                  clusterEvents.map((e, i) => (
                    <LogLine key={i} time={e.time} level={e.level} msg={e.msg} color={e.color} />
                  ))
                ) : (
                  <>
                    <LogLine time="08:42:01" level="INFO" msg="Scaling replica set 'frontend-service' to 3" />
                    <LogLine time="08:42:05" level="WARN" msg="Pod 'payment-8x2' reported high memory pressure (89%)" />
                    <LogLine time="08:42:10" level="INFO" msg="Namespace 'production' policy update: NetworkPolicy-4" />
                    <LogLine time="08:42:15" level="INFO" msg="gRPC handshake established matching: auth -> database" />
                    <LogLine time="08:42:18" level="ERROR" msg="Failed to scrape metrics from node-3 (Connection Refused)" color="text-rose-400" />
                    <LogLine time="08:42:22" level="INFO" msg="Gemini SRE Analysis: CPU threshold adjusted for analytics-service" />
                    <LogLine time="08:42:30" level="INFO" msg="Proactive health check passed for: auth-service" />
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Modals */}
      <AnimatePresence>
        {showConnectModal && (
          <ConnectClusterModal 
            onClose={() => setShowConnectModal(false)}
            onConnect={handleConnectK8s}
            isLoading={isConnecting}
            isConnected={isK8sConnected}
            context={kubeContext}
            error={connectError}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function ConnectClusterModal({ onClose, onConnect, isLoading, isConnected, context, error }: { onClose: () => void, onConnect: (yaml: string) => void, isLoading: boolean, isConnected: boolean, context: string | null, error: string | null }) {
  const [yaml, setYaml] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const content = event.target?.result as string;
        setYaml(content);
      };
      reader.readAsText(file);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-6"
    >
      <motion.div 
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200"
      >
        <div className="p-8">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-indigo-100 rounded-lg flex items-center justify-center">
                <Network className="text-indigo-600 w-6 h-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-900">Kubernetes Connection</h3>
                <p className="text-sm text-slate-500">Connect a real cluster for live discovery.</p>
              </div>
            </div>
            <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
              <RefreshCw className="w-5 h-5 text-slate-400 rotate-45" />
            </button>
          </div>

          {error && (
            <div className="mb-6 p-4 bg-rose-50 border border-rose-100 rounded-xl flex items-start gap-4 animate-shake">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
              <div>
                <p className="text-xs font-bold text-rose-900">Connection Error</p>
                <p className="text-[10px] text-rose-800 mt-1">{error}</p>
              </div>
            </div>
          )}

          {isConnected ? (
            <div className="space-y-6">
               <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-xl flex items-start gap-4">
                 <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0" />
                 <div>
                   <p className="text-sm font-bold text-emerald-900">Cluster Connected Successfully</p>
                   <p className="text-xs text-emerald-800 mt-1">Context: <span className="font-mono font-bold">{context}</span></p>
                 </div>
               </div>
               <p className="text-xs text-slate-500 leading-relaxed">
                 All resource discovery, dependency mapping, and multi-agent AI analysis are now working with real-time data from your cluster.
               </p>
               <button onClick={onClose} className="w-full py-3 bg-slate-900 text-white font-bold rounded-xl hover:bg-slate-800 transition-all">
                 Return to Platform
               </button>
            </div>
          ) : (
            <div className="space-y-6">
               <div>
                 <div className="flex items-center justify-between mb-2 px-1">
                   <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest">Kubeconfig (YAML)</label>
                   <button 
                     onClick={() => {
                        setYaml('');
                        if (fileInputRef.current) fileInputRef.current.value = '';
                     }}
                     className="text-[10px] font-bold text-rose-600 hover:text-rose-700 underline flex items-center gap-1"
                   >
                     Clear
                   </button>
                   <button 
                     onClick={() => fileInputRef.current?.click()}
                     className="text-[10px] font-bold text-indigo-600 hover:text-indigo-700 underline flex items-center gap-1"
                   >
                     <RefreshCw className="w-3 h-3 rotate-90" />
                     Upload File
                   </button>
                   <input 
                     type="file" 
                     ref={fileInputRef} 
                     onChange={handleFileChange} 
                     accept=".yaml,.yml,text/*" 
                     className="hidden" 
                   />
                 </div>
                 <textarea 
                   value={yaml}
                   onChange={(e) => setYaml(e.target.value)}
                   className="w-full h-48 bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs font-mono focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none resize-none"
                   placeholder="Paste your kubeconfig content here or upload a file..."
                 />
                 <p className="text-[10px] text-slate-400 mt-2 px-1 italic">
                   Note: For security, your config is only stored in memory for the duration of this session and used to build the resource graph.
                 </p>
               </div>

               <div className="flex gap-4">
                 <button 
                   onClick={() => onConnect('')}
                   disabled={isLoading}
                   className="flex-1 py-3 border border-slate-200 text-slate-600 font-bold rounded-xl hover:bg-slate-50 transition-all text-sm disabled:opacity-50"
                 >
                   Try Default
                 </button>
                 <button 
                   onClick={() => onConnect(yaml)}
                   disabled={isLoading || !yaml}
                   className="flex-[2] py-3 bg-indigo-600 text-white font-bold rounded-xl shadow-lg shadow-indigo-200 hover:bg-indigo-700 transition-all text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                 >
                   {isLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4 fill-current" />}
                   Connect & Discover
                 </button>
               </div>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

function LogLine({ time, level, msg, color = "text-slate-300" }: any) {
  return (
    <div className="flex gap-4">
      <span className="text-slate-500 shrink-0">{time}</span>
      <span className={`font-bold shrink-0 w-12 ${level === 'ERROR' ? 'text-rose-500' : level === 'WARN' ? 'text-yellow-500' : 'text-emerald-500'}`}>{level}</span>
      <span className={color}>{msg}</span>
    </div>
  );
}


function ServiceMesh({ services, traffic, activeService, onSelect }: { 
  services: K8sService[], 
  traffic: TrafficEvent[], 
  activeService: K8sService | null,
  onSelect: (svc: K8sService) => void
}) {
  // Dynamically calculate positions for services that are not in SERVICE_POSITIONS
  const positions = useMemo(() => {
    const pos: Record<string, { x: number, y: number }> = { ...SERVICE_POSITIONS };
    
    // Simple layout algorithm: Circle or Grid
    // Filter services that don't have positions
    const unpositioned = services.filter(s => !pos[s.id] && !pos[s.name]);
    
    if (unpositioned.length > 0) {
      const centerX = CANVAS_WIDTH / 2;
      const centerY = CANVAS_HEIGHT / 2;
      const radius = 180;
      
      unpositioned.forEach((svc, i) => {
        const angle = (i / unpositioned.length) * 2 * Math.PI;
        pos[svc.id] = {
           x: centerX + radius * Math.cos(angle),
           y: centerY + radius * Math.sin(angle)
        };
      });
    }
    
    return pos;
  }, [services]);

  return (
    <svg width={CANVAS_WIDTH} height={CANVAS_HEIGHT} className="w-full h-full">
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#cbd5e1" />
        </marker>
        <filter id="glow">
          <feGaussianBlur stdDeviation="2" result="coloredBlur"/>
          <feMerge>
            <feMergeNode in="coloredBlur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
      </defs>

      {/* Dynamic connections based on shared labels or service name matches */}
      {services.map((svc, idx) => {
        const pos = positions[svc.id] || positions[svc.name];
        if (!pos) return null;

        // Use real dependencies if available, otherwise fallback to index-based for visual mesh
        const discovery = (window as any)._liveDiscovery;
        const realDep = discovery?.dependencies?.find((d: any) => d.service === svc.name);
        
        if (realDep && realDep.podCount > 0) {
           // This is a simplification, we would need to map podIds to services
           // But for now let's just use the previous logic or enhance it
        }

        const nextSvc = services[(idx + 1) % services.length];
        const nextPos = nextSvc ? (positions[nextSvc.id] || positions[nextSvc.name]) : null;

        return nextPos && (
          <line 
            key={`${svc.id}-link`}
            x1={pos.x} y1={pos.y} x2={nextPos.x} y2={nextPos.y}
            stroke="#cbd5e1" strokeWidth="1" strokeDasharray="4 4"
            className="opacity-50"
          />
        );
      })}

      {/* Active Traffic Packets */}
      {traffic.map(t => {
        const source = positions[t.sourceId];
        const target = positions[t.targetId];
        if (!source || !target) return null;

        return (
          <motion.circle
            key={t.id}
            initial={{ cx: source.x, cy: source.y, opacity: 0.8 }}
            animate={{ cx: target.x, cy: target.y, opacity: 0 }}
            transition={{ duration: 1.5, ease: "linear" }}
            r="3"
            fill={t.status === 'success' ? '#10b981' : '#ef4444'}
            filter="url(#glow)"
          />
        );
      })}

      {/* Services Nodes */}
      {services.map((svc, index) => {
        const pos = positions[svc.id] || positions[svc.name];
        if (!pos) return null;
        const isActive = activeService?.id === svc.id;

        return (
          <g 
            key={svc.id || index} 
            className="cursor-pointer group"
            onClick={() => onSelect(svc)}
          >
            {/* Connection Node Plate */}
            <motion.rect
              animate={{ 
                stroke: isActive ? '#4f46e5' : '#cbd5e1',
                fill: isActive ? 'rgba(79, 70, 229, 0.05)' : '#ffffff'
              }}
              x={pos.x - 50} y={pos.y - 30} width="100" height="60" rx="4"
              strokeWidth={isActive ? 2 : 1}
              className="drop-shadow-sm"
            />
            
            {/* Service Label */}
            <text 
              x={pos.x} y={pos.y - 12} 
              textAnchor="middle" 
              className={`text-[9px] uppercase font-bold tracking-tighter ${isActive ? 'fill-indigo-700' : 'fill-slate-600'}`}
            >
              {svc.name.replace('-service', '').substring(0, 15)}
            </text>

            {/* Pod Indicators */}
            <g transform={`translate(${pos.x - 30}, ${pos.y + 4})`}>
              {svc.pods.slice(0, 5).map((pod, i) => (
                <rect 
                  key={pod.id}
                  x={i * 12} y="0" width="8" height="8" rx="1"
                  className={pod.status === 'Running' ? 'fill-emerald-500' : pod.status === 'Error' || pod.status === 'CrashLoopBackOff' ? 'fill-rose-500 animate-pulse' : 'fill-yellow-500'}
                />
              ))}
              {svc.pods.length > 5 && (
                 <text x="64" y="8" className="fill-slate-500 text-[8px] font-bold">+{svc.pods.length - 5}</text>
              )}
            </g>
          </g>
        );
      })}
    </svg>
  );
}

function ServiceInspector({ service, onClose }: { service: K8sService, onClose: () => void }) {
  const [insights, setInsights] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [liveLogs, setLiveLogs] = useState<{id: number, time: string, msg: string}[]>([]);

  // Log simulation
  useEffect(() => {
    const msgs = [
      "Incoming request from ingress controller",
      "Authorization successful (JWT)",
      "Fetching cache for key: USR_921",
      `Transmitting to downstream service`,
      "Response 200 OK (12ms)",
      "Garbage collection triggered",
      "DB connection pool ping",
      "Memory snapshot taken",
      "Disk I/O flush completed"
    ];
    let counter = 0;
    const interval = setInterval(() => {
      setLiveLogs(prev => [...prev.slice(-7), {
        id: Date.now() + counter++,
        time: new Date().toLocaleTimeString([], { hour12: false }),
        msg: msgs[Math.floor(Math.random() * msgs.length)]
      }]);
    }, 1200);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    setInsights(null);
    const fetchInsights = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/insights', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ serviceData: service }),
        });
        const data = await res.json();
        setInsights(data.insights || "No insights available.");
      } catch (e) {
        console.error(e);
        setInsights("Failed to connect to backend for insights.");
      } finally {
        setLoading(false);
      }
    };
    fetchInsights();
  }, [service.id]);

  return (
    <>
      <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span className="text-sm font-bold uppercase text-slate-800">{service.name}</span>
        </div>
        <button onClick={onClose} className="p-1 hover:bg-slate-200 rounded transition-colors">
          <Menu className="w-4 h-4 text-slate-500" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-6 no-scrollbar">
        {/* AI Insights Section */}
        <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-4 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
             <Zap className="w-4 h-4 text-indigo-600" />
             <span className="text-[10px] uppercase font-bold text-indigo-700 tracking-wider">AI SRE Insights</span>
          </div>
          {loading ? (
             <div className="flex items-center gap-2 text-[10px] text-indigo-600/70 italic font-medium">
               <RefreshCw className="w-3 h-3 animate-spin" />
               Analyzing telemetry...
             </div>
          ) : insights ? (
             <div className="text-[10px] text-slate-700 space-y-2 leading-relaxed font-medium">
               {insights.split('\n').map((line, i) => (
                 <p key={i}>{line}</p>
               ))}
             </div>
          ) : (
            <div className="text-[10px] text-rose-500 font-medium">Insight generation offline</div>
          )}
        </div>

        {/* Resource Usage */}
        <div className="grid grid-cols-3 gap-4">
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <Cpu className="w-3 h-3 text-slate-400" />
              <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500">CPU Load</span>
            </div>
            <p className="text-xl font-bold text-slate-800">{Math.floor(service.pods.reduce((acc, p) => acc + p.cpu, 0) / service.pods.length)}%</p>
          </div>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
             <div className="flex items-center justify-between mb-2">
              <Database className="w-3 h-3 text-slate-400" />
              <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500">RAM Load</span>
            </div>
            <p className="text-xl font-bold text-slate-800">{Math.floor(service.pods.reduce((acc, p) => acc + p.memory, 0) / service.pods.length)}%</p>
          </div>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
             <div className="flex items-center justify-between mb-2">
              <HardDrive className="w-3 h-3 text-slate-400" />
              <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500">PVC Load</span>
            </div>
            <p className="text-xl font-bold text-slate-800">{Math.floor(service.pods.reduce((acc, p) => acc + (p.storage || 0), 0) / service.pods.length)}%</p>
          </div>
        </div>

        {/* Pods List */}
        <div>
          <h4 className="text-[10px] uppercase tracking-widest text-slate-500 mb-3 ml-1 font-bold">Replica Sets</h4>
          <div className="space-y-2">
            {service.pods.map(pod => (
              <div key={pod.id} className="group p-3 bg-white border border-slate-200 rounded-lg hover:border-indigo-300 transition-all shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] text-slate-800 font-bold overflow-hidden text-ellipsis whitespace-nowrap max-w-[150px]">
                    {pod.name}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <div className="flex items-center gap-1 px-1.5 py-0.5 bg-slate-100 rounded text-[9px] font-bold text-slate-500">
                      <RefreshCw className="w-2.5 h-2.5" />
                      {pod.restarts}
                    </div>
                    <div className={`w-1.5 h-1.5 rounded-full ${pod.status === 'Running' ? 'bg-emerald-500' : pod.status === 'Error' || pod.status === 'CrashLoopBackOff' ? 'bg-rose-500 animate-pulse' : 'bg-yellow-500'}`} />
                    <span className="text-[9px] uppercase font-bold text-slate-500">{pod.status}</span>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <div className="flex-1">
                    <div className="flex justify-between text-[8px] font-bold text-slate-500 mb-1">
                      <span>CPU</span>
                      <span>{Math.floor(pod.cpu)}%</span>
                    </div>
                    <div className="h-1 bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full ${pod.cpu > 85 ? 'bg-rose-500' : 'bg-indigo-500'}`} style={{ width: `${pod.cpu}%` }} />
                    </div>
                  </div>
                  <div className="flex-1">
                     <div className="flex justify-between text-[8px] font-bold text-slate-500 mb-1">
                      <span>MEM</span>
                      <span>{Math.floor(pod.memory)}%</span>
                    </div>
                    <div className="h-1 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-blue-500" style={{ width: `${pod.memory}%` }} />
                    </div>
                  </div>
                  <div className="flex-1">
                     <div className="flex justify-between text-[8px] font-bold text-slate-500 mb-1">
                      <span>PVC</span>
                      <span>{Math.floor(pod.storage || 0)}%</span>
                    </div>
                    <div className="h-1 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-purple-500" style={{ width: `${pod.storage || 0}%` }} />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Console / Events */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 font-mono shadow-sm">
           <div className="flex items-center gap-2 mb-3 border-b border-slate-700 pb-2">
             <Terminal className="w-3 h-3 text-slate-400" />
             <span className="text-[10px] text-slate-300 font-bold tracking-wider uppercase">Live Logs</span>
           </div>
           <div className="space-y-1 text-[10px] text-slate-400">
             <AnimatePresence initial={false}>
               {liveLogs.map(log => (
                 <motion.p 
                   key={log.id} 
                   initial={{ opacity: 0, x: -10 }} 
                   animate={{ opacity: 1, x: 0 }} 
                   exit={{ opacity: 0 }}
                 >
                   <span className="text-slate-500 mr-2">[{log.time}]</span>
                   <span className={log.msg.includes('Error') ? 'text-rose-400' : 'text-emerald-400'}>{log.msg}</span>
                 </motion.p>
               ))}
             </AnimatePresence>
             {liveLogs.length === 0 && (
               <p className="text-slate-500 italic">Waiting for log stream...</p>
             )}
           </div>
        </div>
      </div>
    </>
  );
}

function StatCard({ label, value, sub, icon: Icon, trend, color = "text-slate-900", trendColor }: any) {
  return (
    <div className="bg-white border border-slate-200 p-6 rounded-xl relative group overflow-hidden shadow-sm">
      <div className="absolute top-0 right-0 p-4 opacity-[0.03] group-hover:opacity-[0.05] transition-opacity">
        <Icon className="w-16 h-16 text-slate-900" />
      </div>
      <div className="flex items-center gap-3 mb-4">
        <div className="w-8 h-8 rounded-lg bg-slate-50 flex items-center justify-center border border-slate-100">
          <Icon className="w-4 h-4 text-indigo-600" />
        </div>
        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">{label}</span>
      </div>
      <div className="flex items-baseline gap-3 mb-1">
        <span className={`text-3xl font-extrabold tracking-tight ${color}`}>{value}</span>
        {trend && (
          <span className={`text-[11px] font-bold ${trendColor ? trendColor : (trend.startsWith('+') ? 'text-emerald-600' : 'text-rose-500')}`}>
            {trend}
          </span>
        )}
      </div>
      <p className="text-[11px] text-slate-500 font-medium">{sub}</p>
    </div>
  );
}

function NavItem({ icon: Icon, label, active = false, onClick }: { icon: any, label: string, active?: boolean, onClick?: () => void }) {
  return (
    <button onClick={onClick} className={`w-full flex items-center gap-3 px-3 py-2 rounded-md transition-all text-sm group ${
      active ? 'bg-indigo-50 text-indigo-700 font-medium' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
    }`}>
      <Icon className={`w-4 h-4 transition-colors ${active ? 'text-indigo-700' : 'text-slate-400 group-hover:text-slate-600'}`} />
      {label}
    </button>
  );
}

function MetricsDashboard() {
  const [metrics, setMetrics] = useState<HistoricalMetrics | null>(null);

  useEffect(() => {
    const fetchHistory = () => {
      fetch('/api/metrics/history')
        .then(res => res.json())
        .then(data => setMetrics(data))
        .catch(err => console.error(err));
    };
    fetchHistory();
    const interval = setInterval(fetchHistory, 2000);
    return () => clearInterval(interval);
  }, []);

  if (!metrics) {
    return (
      <div className="flex items-center justify-center h-64 border border-slate-200 bg-white rounded-xl shadow-sm text-slate-500 font-medium">
        <RefreshCw className="w-5 h-5 animate-spin mr-3 text-indigo-600" />
        Loading telemetry history...
      </div>
    );
  }

  const formatTime = (isoString: string) => {
    const d = new Date(isoString);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
  };

  return (
    <div className="grid grid-cols-2 lg:grid-cols-3 gap-6">
      <MetricChartCard title="Global CPU Utilization (%)" data={metrics.cpu} formatTime={formatTime} color="#4f46e5" icon={Cpu} />
      <MetricChartCard title="Global Memory Usage (%)" data={metrics.memory} formatTime={formatTime} color="#06b6d4" icon={Database} />
      <MetricChartCard title="Network Traffic (Req/s)" data={metrics.network} formatTime={formatTime} color="#10b981" icon={Network} />
      <MetricChartCard title="Pod Restarts / 5min" data={metrics.restarts} formatTime={formatTime} color="#f59e0b" icon={RefreshCw} />
      <MetricChartCard title="PVC / Storage Util (%)" data={metrics.storage} formatTime={formatTime} color="#8b5cf6" icon={HardDrive} />
      <MetricChartCard title="Disk I/O (MB/s)" data={metrics.diskIO} formatTime={formatTime} color="#ef4444" icon={Activity} />
    </div>
  );
}

function MetricChartCard({ title, data, formatTime, color, icon: Icon }: any) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-8 h-8 rounded-lg bg-slate-50 flex items-center justify-center border border-slate-100">
          <Icon className="w-4 h-4" style={{ color }} />
        </div>
        <h3 className="text-sm font-bold text-slate-800 uppercase tracking-widest">{title}</h3>
      </div>
      <div className="h-64 w-full text-[10px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 5, right: 0, left: -25, bottom: 0 }}>
            <defs>
              <linearGradient id={`color-${title.replace(/[^a-zA-Z]/g, '')}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={color} stopOpacity={0.2} />
                <stop offset="95%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
            <XAxis 
              dataKey="timestamp" 
              tickFormatter={formatTime} 
              axisLine={false} 
              tickLine={false} 
              tick={{ fill: '#94a3b8' }} 
              dy={10} 
            />
            <YAxis 
              axisLine={false} 
              tickLine={false} 
              tick={{ fill: '#94a3b8' }} 
            />
            <RechartsTooltip 
              contentStyle={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px', fontWeight: 'bold' }}
              labelFormatter={(label) => `Time: ${formatTime(label as string)}`}
            />
            <Area 
              type="monotone" 
              dataKey="value" 
              stroke={color} 
              strokeWidth={2}
              fillOpacity={1} 
              fill={`url(#color-${title.replace(/[^a-zA-Z]/g, '')})`} 
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function DocumentationPlatform() {
  const [activeDoc, setActiveDoc] = useState('System Overview');

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm h-full flex">
      {/* Sidebar for Docs */}
      <div className="w-64 border-r border-slate-200 bg-slate-50/50 p-6 flex flex-col gap-6 overflow-y-auto shrink-0">
        <div>
          <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">Architecture</h4>
          <ul className="space-y-1 text-sm">
             <li onClick={() => setActiveDoc('System Overview')} className={`px-2 py-1.5 rounded-md cursor-pointer transition-colors ${activeDoc === 'System Overview' ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-slate-600 hover:bg-slate-100'}`}>System Overview</li>
             <li onClick={() => setActiveDoc('Data Pipeline')} className={`px-2 py-1.5 rounded-md cursor-pointer transition-colors ${activeDoc === 'Data Pipeline' ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-slate-600 hover:bg-slate-100'}`}>Data Pipeline</li>
             <li onClick={() => setActiveDoc('AI Agent Mesh')} className={`px-2 py-1.5 rounded-md cursor-pointer transition-colors ${activeDoc === 'AI Agent Mesh' ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-slate-600 hover:bg-slate-100'}`}>AI Agent Mesh</li>
          </ul>
        </div>
        <div>
          <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">Discovery & Analysis</h4>
          <ul className="space-y-1 text-sm">
             <li onClick={() => setActiveDoc('Real-time Discovery')} className={`px-2 py-1.5 rounded-md cursor-pointer transition-colors ${activeDoc === 'Real-time Discovery' ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-slate-600 hover:bg-slate-100'}`}>Real-time Discovery</li>
             <li onClick={() => setActiveDoc('Dependency Mapping')} className={`px-2 py-1.5 rounded-md cursor-pointer transition-colors ${activeDoc === 'Dependency Mapping' ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-slate-600 hover:bg-slate-100'}`}>Dependency Mapping</li>
          </ul>
        </div>
        <div>
          <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">Deployment</h4>
          <ul className="space-y-1 text-sm">
             <li onClick={() => setActiveDoc('Prerequisites')} className={`px-2 py-1.5 rounded-md cursor-pointer transition-colors ${activeDoc === 'Prerequisites' ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-slate-600 hover:bg-slate-100'}`}>Prerequisites</li>
             <li onClick={() => setActiveDoc('Installation Guide')} className={`px-2 py-1.5 rounded-md cursor-pointer transition-colors ${activeDoc === 'Installation Guide' ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-slate-600 hover:bg-slate-100'}`}>Installation Guide</li>
          </ul>
        </div>
      </div>

      {/* Doc Content */}
      <div className="flex-1 p-10 overflow-y-auto w-full no-scrollbar bg-white">
        <div className="max-w-3xl">
          <div className="flex items-center gap-3 mb-4">
             <span className="px-3 py-1 bg-indigo-100 text-indigo-700 text-[10px] font-bold uppercase tracking-widest rounded-full">v1.2.0</span>
             <span className="text-sm text-slate-500 font-medium">Last updated: Today</span>
          </div>

          <AnimatePresence mode="wait">
            {activeDoc === 'System Overview' && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight mb-6">PodWise AI Platform</h1>
                <div className="prose prose-slate prose-indigo max-w-none">
                  <p className="text-slate-600 leading-relaxed mb-6">
                    PodWise AI is a <strong>Multi-Agent Kubernetes Observability & Dependency Intelligence Platform</strong> designed specifically for single-node orchestration environments (K3s, MicroK8s, Minikube). 
                    It moves <em>beyond monitoring</em> by using AI to interpret real-time pod behavior across CPU, memory, storage, and network vectors.
                  </p>
                  
                  <h2 className="text-xl font-bold text-slate-800 mt-10 mb-4 border-b border-slate-100 pb-2">Mission Statement</h2>
                  <p className="text-slate-600 leading-relaxed italic mb-8">
                    "To decouple complexity from the operator by providing autonomous, AI-driven correlation of pod resource behavior and interdependencies in modern container environments."
                  </p>

                  <h2 className="text-xl font-bold text-slate-800 mt-10 mb-4 border-b border-slate-100 pb-2">The Problem We Solve</h2>
                  <p className="text-slate-600 leading-relaxed mb-4">
                    As microservices scale, understanding why a pod crashed or why latency spiked becomes humanly impossible due to:
                  </p>
                  <ul className="list-disc pl-6 space-y-2 text-slate-600 mb-6 font-medium">
                    <li>Bursty workloads masking gradual leaks.</li>
                    <li>Opaque interdependencies between services.</li>
                    <li>PVC storage stress affecting unrelated workloads.</li>
                    <li>Lack of real-time multi-vector correlation.</li>
                  </ul>
                </div>
              </motion.div>
            )}

            {activeDoc === 'Real-time Discovery' && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight mb-6">Real-time Resource Discovery</h1>
                <div className="prose prose-slate prose-indigo max-w-none">
                  <p className="text-slate-600 leading-relaxed mb-6">
                    Discovery in PodWise AI is not a static list. Our agents use low-level OS hooks (eBPF) to discover every pod across every namespace instantly.
                  </p>
                  <h3 className="font-bold text-slate-900 mt-6 mb-2">Monitored Vectors:</h3>
                  <div className="grid grid-cols-2 gap-4 mb-8">
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                      <p className="font-bold text-indigo-600 text-xs mb-1">CPU & RAM</p>
                      <p className="text-xs text-slate-500 italic">High-resolution sampling</p>
                    </div>
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                      <p className="font-bold text-indigo-600 text-xs mb-1">PVC & Disk I/O</p>
                      <p className="text-xs text-slate-500 italic">Storage throughput correlation</p>
                    </div>
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                      <p className="font-bold text-indigo-600 text-xs mb-1">Network & Latency</p>
                      <p className="text-xs text-slate-500 italic">eBPF packet tracking</p>
                    </div>
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                      <p className="font-bold text-indigo-600 text-xs mb-1">Logs & Events</p>
                      <p className="text-xs text-slate-500 italic">NLP-parsed event streams</p>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {activeDoc === 'AI Agent Mesh' && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight mb-6">The Gemini SRE Agent Mesh</h1>
                <div className="prose prose-slate prose-indigo max-w-none">
                  <p className="text-slate-600 leading-relaxed mb-6">
                    Our unique Multi-Agent AI framework leverages the Gemini 3.0 Flash model to run specialized agents for different resource layers.
                  </p>
                  <div className="space-y-4">
                    <div className="p-4 border-l-4 border-rose-500 bg-rose-50 rounded-r-lg">
                      <h4 className="font-bold text-rose-900 text-sm">Anomaly Agent</h4>
                      <p className="text-xs text-rose-800">Detects deviations from baseline behaviors like sudden CPU spikes or OOM kills.</p>
                    </div>
                    <div className="p-4 border-l-4 border-blue-500 bg-blue-50 rounded-r-lg">
                      <h4 className="font-bold text-blue-900 text-sm">Correlation Agent</h4>
                      <p className="text-xs text-blue-800">Determines if a PVC bottleneck is the root cause of a specific pod's restart loop.</p>
                    </div>
                    <div className="p-4 border-l-4 border-emerald-500 bg-emerald-50 rounded-r-lg">
                      <h4 className="font-bold text-emerald-900 text-sm">Recommendation Agent</h4>
                      <p className="text-xs text-emerald-800">Generates precise YAML patches or scaling commands to resolve the issue.</p>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {activeDoc === 'Dependency Mapping' && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight mb-6">Intelligent Interdependency Mapping</h1>
                <div className="prose prose-slate prose-indigo max-w-none">
                  <p className="text-slate-600 leading-relaxed mb-6">
                    Unlike standard monitoring which treats pods as silos, PodWise AI maps the <em>relationships</em>. It builds a graph of who communicates with whom and how resource exhaustion in one pod cascades into another.
                  </p>
                  <div className="bg-slate-900 rounded-xl p-8 my-8 flex items-center justify-center">
                    <div className="flex flex-col items-center gap-4">
                       <div className="w-20 h-10 border border-slate-700 bg-slate-800 rounded flex items-center justify-center text-indigo-400 font-bold text-xs">Frontend</div>
                       <ArrowRight className="rotate-90 w-4 h-4 text-slate-600" />
                       <div className="flex gap-4">
                         <div className="w-20 h-10 border border-slate-700 bg-slate-800 rounded flex items-center justify-center text-rose-400 font-bold text-xs ring-1 ring-rose-500 animate-pulse">Auth</div>
                         <div className="w-20 h-10 border border-slate-700 bg-slate-800 rounded flex items-center justify-center text-slate-500 font-bold text-xs">Payment</div>
                       </div>
                       <div className="text-[10px] text-rose-500 mt-2 font-mono">Auth Latency affects Frontend Throughput (Correlated)</div>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
            
            {activeDoc === 'Data Pipeline' && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight mb-6">Real-time Data Pipeline</h1>
                <div className="prose prose-slate prose-indigo max-w-none">
                  <p className="text-slate-600 leading-relaxed mb-6">
                    Our pipeline is optimized for sub-second latency on single-node clusters.
                  </p>
                  <div className="bg-slate-900 rounded-xl p-6 overflow-x-auto text-slate-300 font-mono text-xs leading-relaxed">
<pre>{`[K8s Pods/PVC] ──► [eBPF Probes] ──► [Otel Collector] ──┐
                                                 │
[Historical DB] ◄── [Redis Stream] ◄────────────┘
       │                 │
       └─────► [Gemini AI SRE Agent] ──► [NLP Insights/Visualizer]
`}</pre>
                  </div>
                </div>
              </motion.div>
            )}

            {/* Default for untranslated docs */}
            {!['System Overview', 'Real-time Discovery', 'AI Agent Mesh', 'Dependency Mapping', 'Data Pipeline'].includes(activeDoc) && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <h1 className="text-3xl font-extrabold text-slate-900 mb-6">{activeDoc}</h1>
                <p className="text-slate-500">Full documentation for {activeDoc} is available in the technical report or via the platform CLI.</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

function RBACPolicyView({ policies }: { policies: RBACPolicy[] }) {
  const [searchTerm, setSearchTerm] = useState('');
  
  const filteredPolicies = policies.filter(p => 
    p.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
    p.role.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-center justify-between mb-8">
           <div>
             <h3 className="text-sm font-bold text-slate-800 uppercase tracking-widest flex items-center gap-2">
               <ShieldCheck className="w-5 h-5 text-indigo-600" />
               RBAC Policy Explorer
             </h3>
             <p className="text-xs text-slate-500 font-medium mt-1">Audit Role-Based Access Control configuration and service account permissions.</p>
           </div>
           <div className="flex items-center gap-2">
              <span className="px-2 py-1 bg-emerald-50 text-emerald-600 text-[10px] font-bold rounded border border-emerald-100">
                ACTIVE POLICIES: {policies.length}
              </span>
           </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-slate-100">
                <th className="pb-4 pl-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Entity / Binding</th>
                <th className="pb-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Type</th>
                <th className="pb-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Role</th>
                <th className="pb-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Namespace</th>
                <th className="pb-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Permissions</th>
                <th className="pb-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {policies.map(p => (
                <tr key={p.id} className="hover:bg-slate-50 transition-colors group">
                  <td className="py-4 pl-4">
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-slate-800">{p.name}</span>
                      <span className="text-[10px] text-slate-400 font-mono">subject: {p.subject}</span>
                    </div>
                  </td>
                  <td className="py-4">
                    <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded uppercase">
                      {p.type}
                    </span>
                  </td>
                  <td className="py-4 font-mono text-[11px] font-medium text-indigo-600">
                    {p.role}
                  </td>
                  <td className="py-4">
                    <span className={`text-[10px] font-bold ${p.namespace === 'all' ? 'text-rose-600' : 'text-slate-600'}`}>
                      {p.namespace}
                    </span>
                  </td>
                  <td className="py-4">
                    <div className="flex flex-wrap gap-1 max-w-[200px]">
                       {p.permissions.map((perm, i) => (
                         <span key={i} className="text-[9px] font-bold bg-indigo-50 text-indigo-600 px-1.5 py-0.5 rounded border border-indigo-100">
                           {perm}
                         </span>
                       ))}
                    </div>
                  </td>
                  <td className="py-4">
                    <div className="flex items-center gap-1.5">
                      <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      <span className="text-[10px] font-bold text-slate-500 uppercase">Enforced</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6">
        <div className="bg-slate-900 rounded-xl p-6 text-white shadow-lg overflow-hidden relative">
          <div className="absolute top-0 right-0 p-8 opacity-10">
             <ShieldCheck className="w-32 h-32" />
          </div>
          <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4">RBAC Explanation</h4>
          <div className="prose prose-invert prose-xs">
            <p className="text-sm text-slate-300 leading-relaxed mb-4">
              <strong>Role-Based Access Control (RBAC)</strong> is a method of regulating access to computer or network resources based on the roles of individual users within your Kubernetes cluster.
            </p>
            <ul className="text-xs text-slate-400 space-y-2 mb-4">
              <li><strong className="text-slate-200">Role:</strong> A set of permissions. Does not include "subjects".</li>
              <li><strong className="text-slate-200">RoleBinding:</strong> Grants permissions defined in a role to a user or set of users.</li>
              <li><strong className="text-slate-200">ServiceAccount:</strong> Provides an identity for processes that run in a Pod.</li>
            </ul>
            <p className="text-[10px] text-slate-500 italic">PodWise AI audits these policies to ensure Least Privilege compliance.</p>
          </div>
        </div>
        
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
          <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4">AI Policy Audit</h4>
          <div className="flex items-start gap-4 p-4 bg-amber-50 border border-amber-100 rounded-lg">
             <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
             <div>
               <p className="text-xs font-bold text-amber-900 mb-1">Over-privileged User Detected</p>
               <p className="text-[10px] text-amber-800 leading-relaxed">
                 The subject `admin-user` has `cluster-admin` rights across all namespaces. PodWise recommends restricting this to a scoped role for general operations.
               </p>
             </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function AIInvestigator({ clusterState, autoRemediate }: { clusterState: any, autoRemediate: () => void }) {
  const [analysis, setAnalysis] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [chat, setChat] = useState<{ role: 'user' | 'agent', text: string }[]>([]);
  const [querying, setQuerying] = useState(false);

  const runAnalysis = () => {
    setLoading(true);
    fetch('/api/analyze-cluster', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clusterState })
    })
    .then(res => res.json())
    .then(data => setAnalysis(data))
    .catch(err => console.error(err))
    .finally(() => setLoading(false));
  };

  useEffect(() => {
      runAnalysis();
    }, [clusterState?.services?.length, clusterState?.traffic?.length]);

  const handleQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;

    const userText = query.trim();
    setChat(prev => [...prev, { role: 'user', text: userText }]);
    setQuery('');
    setQuerying(true);

    try {
      const res = await fetch('/api/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: userText, clusterState })
      });
      const data = await res.json();
      setChat(prev => [...prev, { role: 'agent', text: data.answer || "No response generated." }]);
    } catch (e) {
      setChat(prev => [...prev, { role: 'agent', text: "Error connecting to AI SRE agent." }]);
    } finally {
      setQuerying(false);
    }
  };

  return (
    <div className="grid grid-cols-3 gap-6 h-[700px]">
      <div className="col-span-2 flex flex-col gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm flex-1 overflow-y-auto no-scrollbar">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center">
              <Bot className="w-5 h-5 text-indigo-700" />
            </div>
            <div>
               <h3 className="text-sm font-bold text-slate-800 uppercase tracking-widest">Multi-Agent AI Analysis</h3>
               <p className="text-xs text-slate-500 font-medium tracking-wide">CPU • Memory • Network • Logs • PVC/Storage • Dependency • Recommendations</p>
            </div>
            {loading ? (
               <RefreshCw className="w-4 h-4 text-indigo-600 animate-spin ml-auto" />
            ) : (
               <button onClick={runAnalysis} className="ml-auto flex items-center gap-2 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 rounded text-xs font-bold transition-colors">
                  <RefreshCw className="w-3 h-3" />
                  Rerun Analysis
               </button>
            )}
          </div>

          {!analysis && !loading ? (
             <div className="text-sm text-slate-500 italic">Analysis failed to load.</div>
          ) : loading && !analysis ? (
             <div className="text-sm text-slate-500 italic">AI Agents are inspecting cluster telemetry...</div>
          ) : (
            <div className="space-y-8">
              {/* Anomalies */}
              <div>
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                   <AlertCircle className="w-4 h-4" /> Detected Anomalies
                </h4>
                {analysis?.anomalies?.length > 0 ? (
                  <div className="space-y-3">
                    {analysis.anomalies.map((a: any, i: number) => (
                      <div key={i} className="bg-rose-50 border border-rose-100 rounded-lg p-4 shadow-sm flex items-start gap-4">
                        <div className="bg-rose-100 text-rose-600 font-bold text-[10px] uppercase px-2 py-1 rounded">
                          {a.type}
                        </div>
                        <div>
                           <p className="text-sm font-bold text-slate-800 mb-1">{a.service}</p>
                           <p className="text-xs font-medium text-rose-800">{a.description}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-emerald-600 font-medium">No critical anomalies detected.</p>
                )}
              </div>

              {/* Dependencies & Cascading Risks */}
              <div>
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                   <Network className="w-4 h-4" /> Interdependency Risks
                </h4>
                {analysis?.dependencies?.length > 0 ? (
                  <div className="space-y-3">
                    {analysis.dependencies.map((d: any, i: number) => (
                      <div key={i} className="bg-amber-50 border border-amber-100 rounded-lg p-4 shadow-sm">
                        <div className="flex items-center gap-2 mb-2 text-xs font-bold text-amber-900">
                          {d.chain.map((c: string, idx: number) => (
                            <span key={idx} className="flex items-center gap-2">
                              <span className="bg-amber-200/50 px-2 py-0.5 rounded">{c}</span>
                              {idx < d.chain.length - 1 && <ArrowRight className="w-3 h-3 text-amber-400" />}
                            </span>
                          ))}
                        </div>
                        <p className="text-xs font-medium text-amber-800">{d.risk}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">No cascading failure paths identified.</p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* AI Recommendations */}
        <div className="bg-indigo-600 text-white rounded-xl p-6 shadow-md">
           <h4 className="text-xs font-bold text-indigo-200 uppercase tracking-widest mb-4 flex items-center gap-2">
              <Sparkles className="w-4 h-4" /> AI Recommendations
           </h4>
           {analysis?.recommendations?.length > 0 ? (
             <div className="space-y-4">
               <ul className="space-y-3">
                 {analysis.recommendations.map((r: string, i: number) => (
                   <li key={i} className="flex gap-3 text-sm font-medium">
                     <span className="text-indigo-300">•</span>
                     {r}
                   </li>
                 ))}
               </ul>
               <button
                 onClick={autoRemediate}
                 className="bg-white text-indigo-600 hover:bg-indigo-50 px-4 py-2 rounded text-xs font-bold uppercase tracking-wider flex items-center gap-2 transition-all shadow-sm w-fit"
               >
                 <ShieldCheck className="w-4 h-4" />
                 Apply Recommendations (Auto-Remediate)
               </button>
             </div>
           ) : (
             <p className="text-sm text-indigo-200 italic">No recommendations available.</p>
           )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl flex flex-col shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50">
          <h3 className="text-sm font-bold text-slate-800 uppercase tracking-widest flex items-center gap-2">
            <Search className="w-4 h-4 text-indigo-600" />
            NLP Query Interface
          </h3>
        </div>
        
        <div className="flex-1 overflow-y-auto p-4 space-y-4 no-scrollbar bg-slate-50">
           {chat.length === 0 && (
             <div className="text-center text-slate-400 text-xs italic mt-10">
               Ask about the cluster state...<br/>
               "Why is payment-service unstable?"
             </div>
           )}
           {chat.map((msg, i) => (
             <div key={i} className={`flex flex-col max-w-[85%] ${msg.role === 'user' ? 'self-end items-end ml-auto' : 'self-start items-start'}`}>
               <span className={`text-[10px] font-bold uppercase tracking-wider mb-1 ${msg.role === 'user' ? 'text-slate-400' : 'text-indigo-500'}`}>
                 {msg.role === 'user' ? 'You' : 'AI Agent'}
               </span>
               <div className={`px-4 py-2.5 rounded-2xl text-sm font-medium shadow-sm ${
                 msg.role === 'user' ? 'bg-indigo-600 text-white rounded-br-sm' : 'bg-white border border-slate-200 text-slate-700 rounded-tl-sm'
               }`}>
                 {msg.text}
               </div>
             </div>
           ))}
           {querying && (
             <div className="text-xs text-indigo-500 font-medium italic flex items-center gap-2">
               <div className="w-1.5 h-1.5 bg-indigo-500 rounded-full animate-bounce" />
               <div className="w-1.5 h-1.5 bg-indigo-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
               <div className="w-1.5 h-1.5 bg-indigo-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
             </div>
           )}
        </div>

        <form onSubmit={handleQuery} className="p-4 bg-white border-t border-slate-100">
           <div className="relative">
             <input
               value={query}
               onChange={(e) => setQuery(e.target.value)}
               placeholder="Query cluster state..."
               className="w-full bg-slate-50 border border-slate-200 text-sm font-medium text-slate-800 rounded-lg pl-4 pr-10 py-3 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all placeholder:text-slate-400 placeholder:font-normal"
               disabled={querying}
             />
             <button disabled={querying || !query.trim()} className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-md transition-colors">
               <Sparkles className="w-4 h-4" />
             </button>
           </div>
        </form>
      </div>
    </div>
  );
}


