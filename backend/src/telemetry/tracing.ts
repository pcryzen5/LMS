import { SpanStatusCode, trace } from '@opentelemetry/api';

/**
 * Tracing hooks use only the vendor-neutral @opentelemetry/api package. Without an OpenTelemetry SDK
 * registered in the process (see docs/operations-and-recovery.md) these calls are no-ops. No exporter,
 * collector or vendor is configured by this repository.
 */
const tracer = trace.getTracer('learnsphere-backend', '1.0.0');

export async function withSpan<T>(
  name: string,
  attributes: Record<string, string | number | boolean>,
  fn: () => Promise<T>
): Promise<T> {
  return tracer.startActiveSpan(name, { attributes }, async (span) => {
    try {
      return await fn();
    } catch (err) {
      span.recordException(err instanceof Error ? err : new Error(String(err)));
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw err;
    } finally {
      span.end();
    }
  });
}
