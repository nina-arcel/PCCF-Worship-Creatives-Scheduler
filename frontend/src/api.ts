import axios from "axios";
import { supabase } from "./supabase";

export const api = axios.create({
  baseURL: "/api",
});

api.interceptors.request.use(async (config) => {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (session?.access_token) {
    config.headers.Authorization = "Bearer " + session.access_token;
  }
  return config;
});

// The last answer for each address, so returning to a tab shows it right away
// while a fresh copy loads. Any change empties it, because it may affect every tab.
const saved = new Map<string, unknown>();
const loading = new Map<string, Promise<unknown>>();
let generation = 0;

export function clearSaved() {
  generation += 1;
  saved.clear();
  loading.clear();
}

export const savedCopy = <T>(url: string) => saved.get(url) as T | undefined;

/** Loads fresh data. Parts of a screen asking for the same thing share one request. */
export function load<T>(url: string): Promise<T> {
  const existing = loading.get(url);
  if (existing) return existing as Promise<T>;
  const started = generation;
  const request = api.get<T>(url).then(({ data }) => {
    // An answer from before a change, or for someone who signed out, is not kept.
    if (started === generation) saved.set(url, data);
    return data;
  }).finally(() => {
    if (loading.get(url) === request) loading.delete(url);
  });
  loading.set(url, request);
  return request;
}

const listeners = new Set<() => void>();

/** Calls back after this person changes something. Returns a function to stop. */
export function onServerChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const isChange = (method?: string) => (method ?? "get").toLowerCase() !== "get";
api.interceptors.request.use((config) => {
  if (isChange(config.method)) clearSaved();
  return config;
});
api.interceptors.response.use((response) => {
  if (isChange(response.config.method)) {
    clearSaved();
    listeners.forEach((listener) => listener());
  }
  return response;
});
