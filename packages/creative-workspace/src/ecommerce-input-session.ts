import type { Category, ToolId } from "./EcommerceWorkbench";

// Retain actual File objects across page unmounts in this app session.
// No object URLs, credentials, localStorage serialization, or background uploads.
// Empty arrays are authoritative too: navigating must never undo an explicit removal.
export const ecommerceInputSession: {
  current?: {
    workspaceMode?: "initial" | "fresh" | "record";
    creationModes?: Partial<Record<ToolId, "ai" | "manual">>;
    category: Category;
    tool: ToolId;
    files: File[];
    referencesByTool: Partial<Record<ToolId, File[]>>;
    referenceVideo: File | null;
    selectedBatchId: string | null;
    byTool: Partial<Record<ToolId, {
      files: File[];
      referenceVideo: File | null;
      selectedBatchId: string | null;
      workspaceMode?: "initial" | "fresh" | "record";
    }>>;
  };
} = {};
