import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from './src/index.js' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'cultor-tcg-preise',
    entrypoint,
    compatibilityDate: '2026-12-18',
    env: {
      // Zwischenspeicher für Preise und Tageszähler
      DB: bindings.d1({ name: 'cultor-tcg-preise' }),
      // Zugang zur Preisquelle, wird nur bei Cloudflare eingetragen (nie hier)
      TCGGRAPH_KEY: bindings.secret(),
      // Anfragen pro Minute und Anschluss
      LIMIT: bindings.rateLimit({ namespace: '2001', simple: { limit: 60, period: 60 } }),
    },
    logpush: false,
    observability: {
      enabled: false,
      logs: { enabled: false, invocationLogs: false, persist: false },
      traces: { enabled: false, persist: false },
      issues: { enabled: false },
    },
  },
});
