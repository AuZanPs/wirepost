import { createHttpClient, createPortalApi, createPublicApi, createSecretApi } from "./api";

const SECRET_KEY = "wirepost.secretKey";
const PORTAL_TOKEN = "wirepost.portalToken";

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    /* storage unavailable (private mode); the session simply will not persist */
  }
}

// In-memory copies so the app keeps working when sessionStorage is blocked.
let secretKey: string | null = read(SECRET_KEY);
let portalToken: string | null = read(PORTAL_TOKEN);

type Listener = () => void;
const unauthorizedListeners = new Set<Listener>();

export const session = {
  getSecretKey: () => secretKey,
  setSecretKey(key: string | null) {
    secretKey = key;
    write(SECRET_KEY, key);
  },
  getPortalToken: () => portalToken,
  setPortalToken(token: string | null) {
    portalToken = token;
    write(PORTAL_TOKEN, token);
  },
  /** Subscribe to 401s from the secret-key client. Returns an unsubscribe function. */
  onUnauthorized(fn: Listener) {
    unauthorizedListeners.add(fn);
    return () => {
      unauthorizedListeners.delete(fn);
    };
  },
};

export const SECRET_KEY_PATTERN = /^wp_sk_[A-Za-z0-9_]{8,}$/;
export const PORTAL_TOKEN_PATTERN = /^wp_pt_[A-Za-z0-9_.-]{8,}$/;

export const api = createSecretApi(
  createHttpClient({
    getToken: () => secretKey,
    onUnauthorized: () => {
      session.setSecretKey(null);
      unauthorizedListeners.forEach((fn) => fn());
    },
  }),
);

export const portalApi = createPortalApi(createHttpClient({ getToken: () => portalToken }));

export const publicApi = createPublicApi(createHttpClient({ getToken: () => null }));

/** Build a one-off client for a key that is not stored yet (used to verify a key on sign-in). */
export function secretApiFor(key: string) {
  return createSecretApi(createHttpClient({ getToken: () => key }));
}
