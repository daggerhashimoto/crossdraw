import type { Requests } from "../src/server/requests";
import type { radar } from "../src/scanner/radar";
export type RequestView = ReturnType<Requests["get"]>;
export type Quote = RequestView["quote"];
export type Receipt = NonNullable<RequestView["receipt"]>;
export type Mode = RequestView["mode"];
export type Radar = ReturnType<typeof radar> & {
  loaded?: number;
  collecting?: boolean;
  missing?: string[];
};
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const data = await response.json();
  if (!response.ok || data.error) throw Error(data.error ?? "Request failed");
  return data;
}
export const fmt = (v: number, digits = 2) =>
  v.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
export const amount = (v: string, digits = 2) => fmt(Number(v) / 1e6, digits);
export const pct = (p: number) => fmt(p * 100) + "%";
export const when = (seconds: number) =>
  new Date(seconds * 1000).toISOString().slice(0, 16).replace("T", " ") +
  " UTC";
export const short = (id: string) => id.slice(0, 8) + "…" + id.slice(-6);
