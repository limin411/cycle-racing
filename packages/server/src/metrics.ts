/**
 * Lightweight Prometheus-compatible /metrics registry for Cycle Racing v2.
 */
import client from 'prom-client';

export const metricsRegistry = new client.Registry();
client.collectDefaultMetrics({ register: metricsRegistry, prefix: 'cycle_racing_' });

export const activeRoomsGauge = new client.Gauge({
  name: 'cycle_racing_active_rooms',
  help: 'Number of live Colyseus race rooms',
  registers: [metricsRegistry],
});

export const connectedPlayersGauge = new client.Gauge({
  name: 'cycle_racing_connected_players',
  help: 'Number of connected human players across all rooms',
  registers: [metricsRegistry],
});

export const aiRacersGauge = new client.Gauge({
  name: 'cycle_racing_ai_racers',
  help: 'Number of active AI racers across all rooms',
  registers: [metricsRegistry],
});

export const tvWatchersGauge = new client.Gauge({
  name: 'cycle_racing_tv_watchers',
  help: 'Number of connected read-only /tv broadcast observers',
  registers: [metricsRegistry],
});

export const physicsTickDuration = new client.Histogram({
  name: 'cycle_racing_physics_tick_duration_seconds',
  help: 'Duration of a single 60 Hz Rapier 3D simulation step',
  buckets: [0.0005, 0.001, 0.002, 0.004, 0.008, 0.016, 0.032],
  registers: [metricsRegistry],
});

export const httpRequestsCounter = new client.Counter({
  name: 'cycle_racing_http_requests_total',
  help: 'Total HTTP requests served',
  labelNames: ['method', 'route', 'status'],
  registers: [metricsRegistry],
});

export const clientTelemetryCounter = new client.Counter({
  name: 'cycle_racing_client_telemetry_total',
  help: 'Telemetry events reported by browsers',
  labelNames: ['kind', 'quality', 'renderer'],
  registers: [metricsRegistry],
});

export const clientFpsHistogram = new client.Histogram({
  name: 'cycle_racing_client_fps',
  help: 'Client FPS samples by quality tier and renderer backend',
  labelNames: ['quality', 'renderer'],
  buckets: [15, 25, 35, 45, 55, 60, 90, 120],
  registers: [metricsRegistry],
});

export async function renderMetrics(): Promise<string> {
  return metricsRegistry.metrics();
}
