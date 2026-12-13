import type { UpdateHandle, UpdateProgressEvent } from "./updater";
import { isMac } from "./platform";

export type InstallPhase =
  | "idle"
  | "downloading"
  | "verifying"
  | "ready"
  | "preparing"
  | "installing"
  | "installed"
  | "error";
export interface InstallState {
  phase: InstallPhase;
  speed?: number;
  downloaded: number;
  total: number;
  error: string | null;
}
export const initialInstallState: InstallState = {
  phase: "idle",
  downloaded: 0,
  total: 0,
  error: null,
};

/** One pinned update, shared by every UI entry. Never installs during download. */
export class UpdateSession {
  state: InstallState = initialInstallState;
  private busy = false;
  get canRefresh() {
    return !this.busy && this.state.phase === "error";
  }
  constructor(
    readonly handle: UpdateHandle,
    private notify: (state: InstallState) => void,
    private prepare: () => Promise<void>,
    private relaunch: () => Promise<void>,
    private release: () => Promise<void> = async () => {},
  ) {}
  private set(change: Partial<InstallState>) {
    this.state = { ...this.state, ...change };
    this.notify(this.state);
  }
  async download(): Promise<void> {
    if (this.busy || ["ready", "installed"].includes(this.state.phase)) return;
    if (this.handle.manual || !this.handle.download || !this.handle.install)
      throw Error("此版本不支持应用内更新");
    this.busy = true;
    this.set({
      phase: "downloading",
      downloaded: 0,
      total: 0,
      speed: undefined,
      error: null,
    });
    let sampledAt = performance.now();
    let sampleBytes = 0;
    let lastPaint = -Infinity;
    let finished = false;
    try {
      await this.handle.download((event: UpdateProgressEvent) => {
        if (finished) return;
        const now = performance.now();
        if (event.event === "Started") {
          sampledAt = now;
          sampleBytes = 0;
          this.set({
            total: event.total ?? 0,
            downloaded: 0,
            speed: undefined,
          });
        } else if (event.event === "Progress") {
          const downloaded = this.state.downloaded + (event.downloaded ?? 0);
          let speed = this.state.speed;
          if (now - sampledAt >= 500) {
            speed = ((downloaded - sampleBytes) * 1000) / (now - sampledAt);
            sampledAt = now;
            sampleBytes = downloaded;
          }
          // Keep every byte, but do not re-render the whole context per packet.
          this.state = { ...this.state, downloaded, speed };
          if (now - lastPaint >= 150 || downloaded === this.state.total) {
            lastPaint = now;
            this.notify(this.state);
          }
        } else if (event.event === "Finished") {
          finished = true;
          this.set({ phase: "verifying" });
        }
      });
      this.set({ phase: "ready" });
    } catch {
      this.set({
        phase: "error",
        error: finished
          ? "更新包校验未通过，未安装。请重新下载官方更新包。"
          : "更新下载失败，未安装。请检查网络后重新下载。",
      });
    } finally {
      finished = true;
      this.busy = false;
    }
  }
  async installAndRestart(): Promise<void> {
    if (this.busy || !["ready", "installed"].includes(this.state.phase)) return;
    this.busy = true;
    const alreadyInstalled = this.state.phase === "installed";
    this.set({ phase: "preparing", error: null });
    try {
      await this.prepare();
    } catch (error) {
      this.set({
        phase: alreadyInstalled ? "installed" : "ready",
        error:
          error instanceof Error
            ? error.message
            : "请先完成任务并保存作品，再重试更新。",
      });
      this.busy = false;
      return;
    }
    try {
      if (!alreadyInstalled) {
        this.set({ phase: "installing" });
        // Windows may exit here; all guards must run BEFORE install().
        await this.handle.install!();
      }
      this.set({ phase: "installed" });
      await this.relaunch();
    } catch {
      this.set(
        this.state.phase === "installed"
          ? { error: "更新已安装，自动重启失败。请退出并重新打开兔子助手。" }
          : {
              phase: "error",
              error: isMac()
                ? "安装未完成，请重新下载后重试。若从 DMG 中运行，请先将兔子助手安装到“应用程序”。"
                : "安装未完成，请检查安装目录的写入权限及系统安装授权，然后重新下载重试。",
            },
      );
    } finally {
      try {
        await this.release();
      } catch {
        this.set({
          error: "更新状态清理失败，请退出并重新打开兔子助手后继续。",
        });
      } finally {
        this.busy = false;
      }
    }
  }
}
