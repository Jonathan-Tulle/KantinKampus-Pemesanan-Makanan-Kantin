import { loadConfig } from "../config";
import { initTracing } from "./tracing";

initTracing(loadConfig());
