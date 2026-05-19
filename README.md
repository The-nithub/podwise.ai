# KubeStream

KubeStream is a next-generation AI-driven Kubernetes observability platform. Built securely for production environments, it aggregates streams of telemetry and visualizes active connections using eBPF data.

## Features Let's you

- **Real-time Service Mesh**: See live topology connections and HTTP/gRPC packet streaming. Provides in-depth introspection per-service.
- **AI Investigator (Multi-Agent)**: Monitors metrics with a cohort of virtual agents (CPU, Memory, Storage, Traffic) and uses an NLP model to correlate cascading failures.
- **Chaos Simulations**: Allows developers to instantly inject artificial failures such as "CPU Spikes" and "CrashLoopBackOff" to see how the cluster and AI platform respond.
- **Platform Documentation**: Self-hosted and included standard operational runbooks.

## Project Architecture
- **Frontend Panel**: Vite + React, heavily reliant on Tailwind CSS and Framer Motion. 
- **Graphing Engine**: Recharts for historical metrics. Raw custom SVG with animation parameters for the active Service topology canvas.
- **AI Engine Backend**: Custom Express backend utilizing Google Cloud's official Gemini AI SDK configured via `@google/genai` to parse active metrics into JSON alerts securely server-side.

## Getting Started

1. Set `GEMINI_API_KEY` into your environment configuration.
2. Run `npm run dev` and navigate to the application port.
3. Access "Simulate Chaos" to see alert cascades.
