export * from "./client";
export * from "./system";
export * from "./processes";
export * from "./services";
export * from "./events";
export * from "./maintenance";
export * from "./startup";
export * from "./updates";
export * from "./hardware";
export * from "./network";
export * from "./disks";
export * from "./config";
export * from "./snapshots";
export * from "./diagnostics";
export * from "./aiDiagnostics";

import { systemApi } from "./system";
import { processesApi } from "./processes";
import { servicesApi } from "./services";
import { eventsApi } from "./events";
import { maintenanceApi } from "./maintenance";
import { startupApi } from "./startup";
import { updatesApi } from "./updates";
import { hardwareApi } from "./hardware";
import { networkApi } from "./network";
import { disksApi } from "./disks";
import { configApi } from "./config";
import { snapshotsApi } from "./snapshots";
import { diagnosticsApi } from "./diagnostics";
import { aiDiagnosticsApi } from "./aiDiagnostics";

export const api = {
  system: systemApi,
  processes: processesApi,
  services: servicesApi,
  events: eventsApi,
  maintenance: maintenanceApi,
  startup: startupApi,
  updates: updatesApi,
  hardware: hardwareApi,
  network: networkApi,
  disks: disksApi,
  config: configApi,
  snapshots: snapshotsApi,
  diagnostics: diagnosticsApi,
  aiDiagnostics: aiDiagnosticsApi,
};

export default api;
