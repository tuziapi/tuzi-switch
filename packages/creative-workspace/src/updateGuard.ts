import { ecommercePlannerSessions } from "./ecommerce-planner-session";
import { ecommerceVideos } from "./ecommerce-video-jobs";
import { textChatRuntime } from "../upstream/packages/drawnix/src/services/text-chat/runtime";
import { hasActiveLLMTasks } from "../upstream/packages/drawnix/src/utils/active-tasks";
import { workspaceService } from "../upstream/packages/drawnix/src/services/workspace-service";
import { ecommerceJobs } from "./ecommerce-jobs";
import {
  idPhotoJobs,
  flushPhotoDraft,
  hasUnsavedPhotoDraft,
} from "./id-photo/store";
let runtimeReady = false;
export function setCreativeRuntimeReady(ready: boolean) {
  runtimeReady = ready;
}
const editorGuards = new Set<() => Promise<void>>();
export function registerEditorUpdateGuard(guard: () => Promise<void>) {
  editorGuards.add(guard);
  return () => {
    editorGuards.delete(guard);
  };
}
function checkCreativeTasks() {
  if (!runtimeReady) throw Error("创作任务仍在恢复，请稍后重试更新。");
  if (ecommercePlannerSessions.hasActiveRequests())
    throw Error("电商策划正在生成，请等待完成或停止后再更新。");
  if (ecommerceVideos.getSnapshot().activeId)
    throw Error("电商视频正在生成或保存，请完成后再更新。");
  if (idPhotoJobs.getSnapshot().activeId)
    throw Error("证件照正在生成或保存，请暂停或等待完成后再更新。");
  if (ecommerceJobs.getSnapshot().activeId)
    throw Error("电商图片正在生成或保存，请暂停或等待完成后再更新。");
  if (textChatRuntime.getSnapshot().running.size)
    throw Error("还有生成任务正在运行，请稍后重试。");
}

export async function prepareCreativeUpdate() {
  checkCreativeTasks();
  if (await hasActiveLLMTasks())
    throw Error("还有生成任务正在运行或排队，请完成任务后再重启更新。");
  for (const guard of [...editorGuards]) await guard();
  await textChatRuntime.flush();
  await workspaceService.flushForAppUpdate();
  const stores = [ecommerceJobs, idPhotoJobs, ecommerceVideos];
  await Promise.all(stores.map((store) => store.flushWrites()));
  await flushPhotoDraft();
  if (await hasActiveLLMTasks())
    throw Error("还有生成任务正在运行，请稍后重试。");
  checkCreativeTasks();
  if (
    hasUnsavedPhotoDraft() ||
    stores.some((store) => store.hasPendingWrites())
  )
    throw Error("创作记录正在编辑或保存，请稍后重试更新。");
}
