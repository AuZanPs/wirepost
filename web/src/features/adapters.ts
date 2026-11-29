import type {
  Delivery,
  DeliveryDetail,
  DeliveryListParams,
  Endpoint,
  EndpointInput,
  EventType,
  Message,
  Page,
  Secret,
  Stats,
  StatsWindow,
} from "@/lib/api";
import { api, portalApi } from "@/lib/session";
import { fetchAll } from "@/lib/pagination";

/**
 * The dashboard (secret key) and the hosted portal (portal token) share the same
 * endpoint and delivery screens. Each passes an adapter that knows which routes to call.
 */
export interface EndpointsAdapter {
  /** Query-key prefix that scopes the cache to this app or portal session. */
  scope: readonly unknown[];
  list: (cursor?: string) => Promise<Page<Endpoint>>;
  get: (id: string) => Promise<Endpoint>;
  create: (input: EndpointInput) => Promise<Endpoint>;
  update: (id: string, input: EndpointInput) => Promise<Endpoint>;
  remove: (id: string) => Promise<void>;
  getSecret: (id: string) => Promise<Secret>;
  rotateSecret: (id: string) => Promise<Secret>;
  test: (id: string, eventType?: string) => Promise<Message>;
  eventTypes: () => Promise<EventType[]>;
  /** Not available to portal tokens. */
  recover?: (id: string, since: string) => Promise<{ requeued: number }>;
  stats?: (id: string, window: StatsWindow) => Promise<Stats>;
  /** Portal test events always use wirepost.test. */
  canChooseTestEventType: boolean;
}

export interface DeliveriesAdapter {
  scope: readonly unknown[];
  list: (params: DeliveryListParams) => Promise<Page<Delivery>>;
  get: (id: string) => Promise<DeliveryDetail>;
  retry: (id: string) => Promise<Delivery>;
}

export const eventTypesKey = ["event-types"] as const;

export function dashboardEndpoints(appId: string): EndpointsAdapter {
  return {
    scope: ["app", appId],
    list: (cursor) => api.listEndpoints(appId, { cursor, limit: 50 }),
    get: (id) => api.getEndpoint(appId, id),
    create: (input) => api.createEndpoint(appId, input),
    update: (id, input) => api.updateEndpoint(appId, id, input),
    remove: (id) => api.deleteEndpoint(appId, id),
    getSecret: (id) => api.getSecret(appId, id),
    rotateSecret: (id) => api.rotateSecret(appId, id),
    test: (id, eventType) => api.testEndpoint(appId, id, eventType),
    eventTypes: () => fetchAll((cursor) => api.listEventTypes({ cursor, limit: 100 })),
    recover: (id, since) => api.recoverEndpoint(appId, id, since),
    stats: (id, window) => api.endpointStats(appId, id, window),
    canChooseTestEventType: true,
  };
}

export function dashboardDeliveries(appId: string): DeliveriesAdapter {
  return {
    scope: ["app", appId],
    list: (params) => api.listDeliveries(appId, params),
    get: (id) => api.getDelivery(id),
    retry: (id) => api.retryDelivery(id),
  };
}

export const portalEndpoints: EndpointsAdapter = {
  scope: ["portal"],
  list: (cursor) => portalApi.listEndpoints({ cursor, limit: 50 }),
  get: (id) => portalApi.getEndpoint(id),
  create: (input) => portalApi.createEndpoint(input),
  update: (id, input) => portalApi.updateEndpoint(id, input),
  remove: (id) => portalApi.deleteEndpoint(id),
  getSecret: (id) => portalApi.getSecret(id),
  rotateSecret: (id) => portalApi.rotateSecret(id),
  test: (id) => portalApi.testEndpoint(id),
  eventTypes: async () => (await portalApi.eventTypes()).data ?? [],
  canChooseTestEventType: false,
};

export const portalDeliveries: DeliveriesAdapter = {
  scope: ["portal"],
  list: (params) => portalApi.listDeliveries(params),
  get: (id) => portalApi.getDelivery(id),
  retry: (id) => portalApi.retryDelivery(id),
};
