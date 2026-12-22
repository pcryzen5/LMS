/**
 * Minimal in-process metrics registry rendered in Prometheus text exposition format.
 * Per-process only (not aggregated across instances); scrape every instance.
 */
type Labels = Record<string, string>;

function key(labels: Labels): string {
  return Object.keys(labels)
    .sort()
    .map((k) => `${k}="${String(labels[k]).replace(/[\\"\n]/g, '_')}"`)
    .join(',');
}

const HTTP_BUCKETS = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

class Counter {
  private values = new Map<string, number>();
  constructor(readonly name: string, readonly help: string) {}
  inc(labels: Labels = {}, by = 1): void {
    const k = key(labels);
    this.values.set(k, (this.values.get(k) ?? 0) + by);
  }
  render(): string[] {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} counter`];
    for (const [k, v] of this.values) lines.push(`${this.name}${k ? `{${k}}` : ''} ${v}`);
    return lines;
  }
  reset(): void {
    this.values.clear();
  }
}

class Histogram {
  private data = new Map<string, { buckets: number[]; sum: number; count: number }>();
  constructor(readonly name: string, readonly help: string, readonly bounds: number[]) {}
  observe(labels: Labels, value: number): void {
    const k = key(labels);
    let d = this.data.get(k);
    if (!d) {
      d = { buckets: this.bounds.map(() => 0), sum: 0, count: 0 };
      this.data.set(k, d);
    }
    this.bounds.forEach((b, i) => {
      if (value <= b) d!.buckets[i] += 1;
    });
    d.sum += value;
    d.count += 1;
  }
  render(): string[] {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} histogram`];
    for (const [k, d] of this.data) {
      const base = k ? `${k},` : '';
      this.bounds.forEach((b, i) => lines.push(`${this.name}_bucket{${base}le="${b}"} ${d.buckets[i]}`));
      lines.push(`${this.name}_bucket{${base}le="+Inf"} ${d.count}`);
      lines.push(`${this.name}_sum${k ? `{${k}}` : ''} ${d.sum}`);
      lines.push(`${this.name}_count${k ? `{${k}}` : ''} ${d.count}`);
    }
    return lines;
  }
}

export const httpRequestsTotal = new Counter(
  'learnsphere_http_requests_total',
  'Total HTTP requests by method, route template and status class'
);
export const httpRequestDuration = new Histogram(
  'learnsphere_http_request_duration_seconds',
  'HTTP request latency in seconds',
  HTTP_BUCKETS
);
export const billingWebhooksTotal = new Counter(
  'learnsphere_billing_webhooks_total',
  'Billing webhook outcomes'
);
export const outboxJobsTotal = new Counter(
  'learnsphere_outbox_jobs_total',
  'Outbox job executions by outcome'
);

export function renderMetrics(): string {
  const mem = process.memoryUsage();
  const lines = [
    ...httpRequestsTotal.render(),
    ...httpRequestDuration.render(),
    ...billingWebhooksTotal.render(),
    ...outboxJobsTotal.render(),
    '# HELP process_resident_memory_bytes Resident memory size in bytes',
    '# TYPE process_resident_memory_bytes gauge',
    `process_resident_memory_bytes ${mem.rss}`,
    '# HELP process_uptime_seconds Process uptime in seconds',
    '# TYPE process_uptime_seconds gauge',
    `process_uptime_seconds ${Math.round(process.uptime())}`,
  ];
  return lines.join('\n') + '\n';
}
