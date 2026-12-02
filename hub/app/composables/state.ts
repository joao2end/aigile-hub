export interface ReadyAt { days: number; date: string }
export interface WhenReady {
  basis: { from: string; to: string; days: number; accepted: number; zeroDays: number; mean: number; trials: number } | null;
  items: { id: string; title: string; status: string; position: number; p50: ReadyAt | null; p85: ReadyAt | null; p95: ReadyAt | null }[];
}

export interface HubStateData {
  name: string;
  slug: string;
  today: string;
  now: string;
  queue: { ordered: string[]; unordered: string[] };
  intents: Intent[];
  events: HubEvent[];
  openQuestions: HubEvent[];
  harness: string;
  people: { name: string; role: 'team' | 'client'; function: string; github: string | null }[];
  repositories: { id: string; github: string; branch?: string }[];
  metrics: {
    weeks: { week: string; accepted: number; leadTime?: number | null; loopTime?: number | null; rework?: number; [k: string]: any }[];
    forecast: { min: number; max: number; weeks: number; counts: { week: string; accepted: number }[] } | null;
    whenReady: WhenReady;
  };
  versions: Record<string, number>;
  links: { id: number; intentId: string; repo: string; kind: string; ref: string; title: string | null; url: string | null; state: string | null; author: string | null; at: string }[];
}

/** The team's view of the hub, shared by the pages and refreshed after each action. */
export function useHubState() {
  return useFetch<HubStateData>('/api/state', { key: 'hub-state', dedupe: 'defer' });
}
