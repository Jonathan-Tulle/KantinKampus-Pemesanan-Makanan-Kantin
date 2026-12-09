import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { ExpressInstrumentation } from "@opentelemetry/instrumentation-express";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { Resource } from "@opentelemetry/resources";
import { NodeSDK, core } from "@opentelemetry/sdk-node";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";
import type { AppConfig } from "../config";
import { logger } from "./logger";

let sdk: NodeSDK | null = null;

export function initTracing(config: AppConfig): void {
  if (!config.otelEnabled || sdk) {
    return;
  }

  const exporter = new OTLPTraceExporter({
    url: config.otelExporterEndpoint,
  });

  sdk = new NodeSDK({
    resource: new Resource({
      [ATTR_SERVICE_NAME]: config.otelServiceName,
    }),
    traceExporter: exporter,
    textMapPropagator: new core.W3CTraceContextPropagator(),
    instrumentations: [new HttpInstrumentation(), new ExpressInstrumentation()],
  });

  sdk.start();
  logger.info("OpenTelemetry tracing initialized", undefined, {
    endpoint: config.otelExporterEndpoint,
  });
}

export async function shutdownTracing(): Promise<void> {
  if (!sdk) return;
  await sdk.shutdown();
  sdk = null;
}
