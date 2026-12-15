import { readPlannerPreferences, savePlannerPreferences, type PlannerSource } from "./ecommerce-planner-backend";
import type { PlannerCheckpoint } from "./ecommerce-planner-run";
import { useSyncExternalStore, type SetStateAction } from "react";
import { readDesignDrafts, saveDesignDrafts, type DesignDraft, type DesignPlan } from "./ecommerce-ai-plan";

export const ECOMMERCE_PLANNER_TIMEOUT_MS = 10 * 60 * 1000;

type PlannerSession = {
  checkpoint: PlannerCheckpoint | null;
  selected: string;
  source: PlannerSource;
  count: number;
  editable: boolean;
  planEditable: boolean;
  plan: DesignPlan | null;
  planContext: string;
  planSourceKey: string;
  productToken: string;
  busy: boolean;
  progress: string;
  error: string;
  includeImages: boolean;
  allowServingSuggestion: boolean;
  reviewOpen: boolean;
  settingsOpen: boolean;
  openModules: Record<string, boolean>;
};

// Application-session tasks, independent of any mounted page. Only selected
// drafts use the existing validated v1 persistence; no credentials or image
// payloads are added to browser persistence. Closing the app stops requests.
class EcommercePlannerSessions {
  private sessions = new Map<string, PlannerSession>();
  private requests = new Map<string, AbortController>();
  private deadlines = new Map<string, ReturnType<typeof setTimeout>>();
  private listeners = new Set<() => void>();
  private drafts?: Record<string, DesignDraft | null>;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private emit() { this.listeners.forEach(listener => listener()); }
  getDrafts = () => (this.drafts ??= readDesignDrafts());
  setDraft(key: string, draft: DesignDraft | null) {
    this.drafts = { ...this.getDrafts(), [key]: draft };
    if (!saveDesignDrafts(this.drafts)) {
      this.patch(key, { error: "方案已保留在当前会话，但本机保存失败；退出应用前请复制提示词。" });
    }
    this.emit();
  }
  get(key: string): PlannerSession {
    if (!this.sessions.has(key)) {
      const draft = this.getDrafts()[key];
      this.sessions.set(key, {
        checkpoint: null, ...readPlannerPreferences(), count: 8, editable: draft?.editable ?? false,
        planEditable: draft?.editable ?? false, plan: null, planContext: "", planSourceKey: "", productToken: "",
        busy: false, progress: "", error: "", includeImages: true,
        allowServingSuggestion: false, reviewOpen: false, settingsOpen: false,
        openModules: {},
      });
    }
    return this.sessions.get(key)!;
  }
  patch(key: string, patch: Partial<PlannerSession>) {
    const previous = this.get(key);
    if (Object.entries(patch).every(([field, value]) => Object.is(previous[field as keyof PlannerSession], value))) return;
    this.sessions.set(key, { ...previous, ...patch });
    this.emit();
  }
  set<K extends keyof PlannerSession>(key: string, field: K, value: SetStateAction<PlannerSession[K]>) {
    const previous = this.get(key)[field];
    const next = typeof value === "function"
      ? (value as (p: PlannerSession[K]) => PlannerSession[K])(previous)
      : value;
    this.patch(key, { [field]: next });
    if (field === "selected" || field === "source") {
      const { source, selected } = this.get(key);
      if (!savePlannerPreferences({ source, selected }))
        this.patch(key, { error: "当前选择已生效，但偏好保存失败；重启后需重新选择。" });
    }
  }
  bindProduct(key: string, token: string) {
    const current = this.get(key);
    if (current.productToken && current.productToken !== token) {
      this.requests.get(key)?.abort(new Error("商品资料或图片已变更，旧策划已停止，请重新策划。"));
    }
    this.patch(key, { productToken: token });
  }
  hasActiveRequests() { return this.requests.size > 0; }
  begin(key: string) {
    if (this.requests.has(key)) return;
    const controller = new AbortController();
    this.requests.set(key, controller);
    this.renewDeadline(key, controller);
    this.patch(key, { busy: true, error: "" });
    return controller;
  }
  renewDeadline(key: string, controller: AbortController) {
    if (!this.owns(key, controller) || controller.signal.aborted) return;
    clearTimeout(this.deadlines.get(key));
    this.deadlines.set(key, setTimeout(() => {
      controller.abort(new DOMException("本批策划等待已达 10 分钟", "TimeoutError"));
    }, ECOMMERCE_PLANNER_TIMEOUT_MS));
  }
  stop(key: string) { this.requests.get(key)?.abort(); }
  owns(key: string, controller: AbortController) { return this.requests.get(key) === controller; }
  finish(key: string, controller: AbortController) {
    if (this.requests.get(key) !== controller) return;
    clearTimeout(this.deadlines.get(key));
    this.deadlines.delete(key);
    this.requests.delete(key);
    this.patch(key, { busy: false });
  }
  reset() {
    this.requests.forEach(controller => controller.abort());
    this.requests.clear();
    this.deadlines.forEach(timer => clearTimeout(timer));
    this.deadlines.clear();
    this.sessions.clear();
    this.drafts = undefined;
  }
}

export const ecommercePlannerSessions = new EcommercePlannerSessions();

export function usePlannerSession(key: string) {
  return useSyncExternalStore(ecommercePlannerSessions.subscribe, () => ecommercePlannerSessions.get(key));
}

export function plannerField<K extends keyof PlannerSession>(key: string, state: PlannerSession, field: K):
  [PlannerSession[K], (value: SetStateAction<PlannerSession[K]>) => void] {
  return [state[field], value => ecommercePlannerSessions.set(key, field, value)];
}
