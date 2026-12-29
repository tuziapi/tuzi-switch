import { useImagePreviewUrls } from "../useImagePreviewUrls";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type SetStateAction,
  type CSSProperties,
} from "react";
import {
  ContactRound,
  GripVertical,
  PanelLeftClose,
  PanelLeftOpen,
  Upload,
  Sparkles,
  Download,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  Check,
  X,
  Trash2,
  ImagePlus,
  ScanFace,
  Shirt,
  History,
  LoaderCircle,
  Settings2,
} from "lucide-react";
import { useEcommerceSidebar } from "../useEcommerceSidebar";
import type { CreativeAccountBridge } from "../bridge-types";
import { useSelectableModels } from "../../upstream/packages/drawnix/src/hooks/use-runtime-models";
import { getActiveInvocationPreset } from "../../upstream/packages/drawnix/src/utils/settings-manager";
import { resolveInvocationPlanFromRoute } from "../../upstream/packages/drawnix/src/services/provider-routing";
import { resolveEcommerceModelRef } from "../ecommerce-generation";
import { ecommerceModelSelectionKey } from "../ecommerce-model-capabilities";
import {
  ecommerceImageParameters,
  resolveEcommerceImageParameters,
} from "../ecommerce-creation-plan";
import { createEcommerceExecutor } from "../ecommerce-executor";
import { imageStageLabels } from "../ecommerce-jobs";
import { resolveEcommerceAccountReference } from "../ecommerce-request";
import {
  BACKGROUNDS,
  DEFAULT_CROP,
  DEFAULT_RECIPE,
  OUTFITS,
  PHOTO_SIZES,
  PURPOSES,
  photoDimensions,
  photoMillimeters,
  readRecipe,
  validateRecipe,
  type PhotoRecipe,
  type PhotoCrop,
} from "./catalog";
import {
  decodePhoto,
  drawPhoto,
  exportPhoto,
  importPhoto,
  printPhoto,
  sheetLayout,
} from "./image";
import {
  idPhotoJobs,
  loadPhotoDraft,
  savePhotoDraft,
  savePhotoEdit,
  loadPhotoEdit,
  removePhotoHistory,
} from "./store";
import { PhotoPlans } from "./PhotoPlans";
import {
  MAX_PHOTO_PLANS,
  planPhotoOutputs,
  type PhotoPlan,
  type PhotoOutputMode,
} from "./plans";
import "./id-photo.css";

function useBlobUrl(blob?: Blob) {
  return useImagePreviewUrls(blob ? [blob] : [])[0] || "";
}
function Thumb({ blob, label }: { blob?: Blob; label: string }) {
  const url = useBlobUrl(blob);
  return url ? (
    <img src={url} alt={label} />
  ) : (
    <ContactRound size={24} aria-hidden="true" />
  );
}
function PhotoCanvas({
  blob,
  recipe,
  crop,
  guides,
  onError,
}: {
  blob?: Blob;
  recipe: PhotoRecipe;
  crop: PhotoCrop;
  guides: boolean;
  onError: (message: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const image = useRef<ImageBitmap>();
  const draw = useRef(() => {});
  draw.current = () => {
    if (!image.current || !ref.current) return;
    try {
      drawPhoto(ref.current, image.current, recipe, crop, 1000);
    } catch (e) {
      onError(e instanceof Error ? e.message : "预览失败。");
    }
  };
  useEffect(() => {
    let active = true;
    image.current?.close();
    image.current = undefined;
    if (ref.current) {
      ref.current.width = 1;
      ref.current.height = 1;
    }
    if (blob)
      decodePhoto(blob)
        .then((bitmap) => {
          if (active) {
            image.current = bitmap;
            draw.current();
          } else bitmap.close();
        })
        .catch((e) => {
          if (active) onError(e.message);
        });
    return () => {
      active = false;
      image.current?.close();
      image.current = undefined;
    };
  }, [blob]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => draw.current());
    return () => cancelAnimationFrame(frame);
  }, [recipe, crop]);
  const size = photoDimensions(recipe);
  return (
    <div
      className="idp-photo"
      style={{
        aspectRatio: `${size.width || 295} / ${size.height || 413}`,
        maxWidth: `min(100%, ${(480 * size.width) / size.height}px)`,
      }}
    >
      <canvas ref={ref} aria-label="证件照裁切预览" />
      {guides && (
        <div className="idp-guides" aria-hidden="true">
          <i style={{ top: `${recipe.topPercent}%` }} />
          <i style={{ top: `${recipe.topPercent + recipe.headPercent}%` }} />
          <b />
          <span>辅助线不进入导出</span>
        </div>
      )}
    </div>
  );
}
const errorMessage = (e: unknown) =>
  e instanceof Error ? e.message : "操作失败，请重试。";

export function IdPhotoWorkbench({
  accountBridge,
  onOpenSettings = () => {},
}: {
  accountBridge?: CreativeAccountBridge;
  onOpenSettings?: () => void;
}) {
  const sidebar = useEcommerceSidebar<HTMLDivElement>();
  const state = useSyncExternalStore(
    idPhotoJobs.subscribe,
    idPhotoJobs.getSnapshot,
  );
  const [recipe, setRecipe] = useState<PhotoRecipe>({ ...DEFAULT_RECIPE });
  const [source, setSource] = useState<File>();
  const [loaded, setLoaded] = useState(false);
  const [draftError, setDraftError] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const lock = useRef(false);
  const [model, setModel] = useState("");
  const [count, setCount] = useState(1);
  const [outputMode, setOutputMode] = useState<PhotoOutputMode>("separate");
  const [plans, setPlans] = useState<PhotoPlan[]>([]);
  const [editingPlanId, setEditingPlanId] = useState("");
  const [selected, setSelected] = useState("original");
  const [historyBatchId, setHistoryBatchId] = useState("");
  const [originalCrop, setOriginalCrop] = useState<PhotoCrop>({
    ...DEFAULT_CROP,
  });
  const [resultCrop, setResultCrop] = useState<PhotoCrop>({ ...DEFAULT_CROP });
  const crop = selected === "original" ? originalCrop : resultCrop;
  const setCrop = (value: SetStateAction<PhotoCrop>) =>
    selected === "original" ? setOriginalCrop(value) : setResultCrop(value);
  const [exportRecipe, setExportRecipe] = useState<PhotoRecipe>({
    ...DEFAULT_RECIPE,
  });
  const [editReady, setEditReady] = useState("");
  const [guides, setGuides] = useState(true);
  const [compare, setCompare] = useState(false);
  const [query, setQuery] = useState("");
  const [paper, setPaper] = useState<"six" | "a4">("six");
  const [margin, setMargin] = useState(5);
  const [gap, setGap] = useState(3);
  const [lines, setLines] = useState(true);
  const [review, setReview] = useState<string[]>([]);
  const [deleting, setDeleting] = useState("");
  const uploadRef = useRef<HTMLInputElement>(null);
  const catalog = useSelectableModels("image");
  const models = useMemo(() => catalog.filter(
    (m) => !/^(mj-|midjourney|dall-e)/i.test(m.id),
  ), [catalog]);
  const preset = getActiveInvocationPreset()?.image.defaultModelRef;
  const selectedModel = model
    ? models.find((m) => ecommerceModelSelectionKey(m) === model)
    : models.find(
        (m) =>
          m.id === preset?.modelId &&
          (!preset.profileId || m.sourceProfileId === preset.profileId),
      ) || models[0];
  const modelRef = selectedModel
    ? resolveEcommerceModelRef(
        selectedModel.id,
        preset,
        selectedModel.sourceProfileId,
      )
    : undefined;
  const plan = useMemo(() => {
    const route = modelRef && resolveInvocationPlanFromRoute("image", modelRef);
    if (!route) return null;
    const { protocol, requestSchema } = route.binding;
    return { binding: { protocol, requestSchema } };
  }, [catalog, modelRef?.profileId, modelRef?.modelId]);
  const protocol =
    plan?.binding.requestSchema === "openai.async.image.form"
      ? "openai.async.image.form"
      : plan?.binding.protocol;
  const [parameters, setParameters] = useState<Record<string, string>>({});
  const modelParameters = selectedModel
    ? ecommerceImageParameters(selectedModel.id, protocol, source ? 1 : 0).filter((p) =>
        ["size", "quality", "gpt_quality", "resolution", "imageSize", "thinking"].includes(
          p.id,
        ),
      )
    : [];
  const generationParams = selectedModel
    ? resolveEcommerceImageParameters(selectedModel.id, parameters, protocol, source ? 1 : 0)
    : {};
  const owner = accountBridge?.state.identity?.userId || null;
  const batches = state.batches.filter((b) => b.owner === owner);
  const selectedBatch = batches.find((b) =>
    b.items.some((i) => i.id === selected),
  );
  const historyBatch =
    selectedBatch || batches.find((b) => b.id === historyBatchId) || batches[0];
  const selectedItem = selectedBatch?.items.find((i) => i.id === selected);
  const output = selectedItem?.image;
  const previewSource = selected === "original" ? source : output;
  const originalForCompare = selectedBatch?.references[0] || source;
  const originalUrl = useBlobUrl(originalForCompare);
  const sourceUrl = useBlobUrl(source);
  const purpose = PURPOSES.find((p) => p.id === recipe.purpose)!;
  const validation = validateRecipe(recipe);
  const { outputItems, outputError } = useMemo(() => {
    try {
      return { outputItems: planPhotoOutputs(outputMode, recipe, count, plans), outputError: "" };
    } catch (e) {
      return { outputItems: [], outputError: errorMessage(e) };
    }
  }, [outputMode, recipe, count, plans]);
  const outputCount =
    outputMode === "single"
      ? count
      : plans.filter((p) => p.enabled).reduce((total, p) => total + p.count, 0);
  const exportErrors = validateRecipe(exportRecipe);
  const dimensions = photoDimensions(exportRecipe);
  const millimeters = photoMillimeters(exportRecipe);
  const { sheetCount, sheetError } = useMemo(() => {
    try {
      return { sheetCount: sheetLayout(exportRecipe, paper, margin, gap).count, sheetError: "" };
    } catch (e) {
      return { sheetCount: 0, sheetError: errorMessage(e) };
    }
  }, [exportRecipe, paper, margin, gap]);
  const patch = (changes: Partial<PhotoRecipe>) =>
    setRecipe((r) => ({ ...r, ...changes }));
  const patchExport = (changes: Partial<PhotoRecipe>) =>
    setExportRecipe((r) => ({ ...r, ...changes }));

  useEffect(() => {
    void idPhotoJobs.load();
    let active = true;
    loadPhotoDraft()
      .then((draft) => {
        if (!active) return;
        if (draft) {
          setRecipe(draft.recipe);
          setSource(draft.source);
          setModel(draft.model);
          setCount(draft.count);
          setOutputMode(draft.outputMode || "single");
          setPlans(draft.plans || []);
          setOriginalCrop(draft.crop || { ...DEFAULT_CROP });
          setParameters(draft.parameters || {});
        }
        setLoaded(true);
      })
      .catch((e) => {
        if (active)
          setDraftError(
            `草稿读取失败：${errorMessage(e)} 请保留记录并重新打开。`,
          );
      });
    return () => {
      active = false;
      idPhotoJobs.releaseHistory();
    };
  }, []);
  useEffect(() => {
    if (!loaded || validateRecipe(recipe).length) return;
    // Queue immediately: leaving the page must not lose a pending debounce.
    void savePhotoDraft({
      version: 1,
      recipe,
      source,
      model,
      count,
      outputMode,
      plans,
      crop: originalCrop,
      parameters,
    })
      .then(() => setDraftError(""))
      .catch(() =>
        setDraftError("草稿保存失败，请释放空间。未保存前不会发起生成。"),
      );
  }, [
    loaded,
    recipe,
    source,
    model,
    count,
    originalCrop,
    parameters,
    outputMode,
    plans,
  ]);
  useEffect(() => {
    if (selected !== "original" && !selectedBatch) setSelected("original");
  }, [owner, selected, selectedBatch]);
  useEffect(() => {
    setEditReady("");
    setResultCrop({ ...DEFAULT_CROP });
    setReview([]);
    setCompare(false);
    if (selected === "original") {
      setExportRecipe(recipe);
      setEditReady("original");
      return;
    }
    const base = readRecipe(
      selectedItem?.photoRecipe ?? selectedBatch?.photoRecipe,
    );
    if (!base) {
      setError("记录中的规格不可读取，原始结果已保留。");
      return;
    }
    setExportRecipe(base);
    let active = true;
    loadPhotoEdit(selected)
      .then((edit) => {
        if (active) {
          if (edit) {
            setCrop(edit.crop);
            setExportRecipe(edit.recipe);
          }
          setEditReady(selected);
        }
      })
      .catch(() => {
        if (active) setError("读取裁切设置失败，请重新选择结果。");
      });
    return () => {
      active = false;
    };
  }, [selected, source]);
  useEffect(() => {
    if (selected === "original") setExportRecipe(recipe);
  }, [recipe, selected]);
  useEffect(() => {
    if (
      selected !== "original" &&
      editReady === selected &&
      !exportErrors.length
    )
      void savePhotoEdit(selected, crop, exportRecipe).catch(() =>
        setError("裁切设置未保存，请检查磁盘空间。"),
      );
  }, [selected, editReady, crop, exportRecipe]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (idPhotoJobs.getSnapshot().activeId) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  async function run(operation: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    setError("");
    setMessage("");
    try {
      await operation();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      lock.current = false;
      setWorking(false);
    }
  }
  useEffect(() => {
    setReview([]);
  }, [crop, exportRecipe, selected]);
  const importFiles = (files: File[]) =>
    void run(async () => {
      if (!loaded) throw new Error("草稿尚未恢复，请稍后。");
      if (files.length !== 1) throw new Error("每次请仅导入一张单人正面照片。");
      setSource(await importPhoto(files[0]));
      setSelected("original");
      setOriginalCrop({ ...DEFAULT_CROP });
      setMessage("照片已导入。请确认画面中只有一人、五官清晰。");
    });
  const generate = () =>
    void run(async () => {
      if (!source) throw new Error("请先导入本人照片。");
      if (validation.length) throw new Error(validation[0]);
      if (outputError) throw new Error(outputError);
      const current = modelRef && resolveInvocationPlanFromRoute("image", modelRef);
      if (!current || !plan || !modelRef || !selectedModel ||
          current.binding.protocol !== plan.binding.protocol || current.binding.requestSchema !== plan.binding.requestSchema)
        throw new Error("请在创作配置中绑定可用的图生图模型。");
      if (state.activeId) throw new Error("请先等待或暂停当前证件照任务。");
      await resolveEcommerceAccountReference(
        current.provider.apiKey,
        accountBridge,
      );
      await savePhotoDraft({
        version: 1,
        recipe,
        source,
        model,
        count,
        outputMode,
        plans,
        crop: originalCrop,
        parameters,
      });
      const frozen = structuredClone(recipe);
      const id = await idPhotoJobs.start(
        {
          title:
            outputMode === "separate"
              ? `证件照 · ${plans.filter((p) => p.enabled).length} 个方案 / ${outputCount} 张`
              : `${purpose.name} · ${PHOTO_SIZES.find((s) => s.id === recipe.sizeId)?.name}`,
          tool: "id-photo",
          modelRef,
          owner,
          size: generationParams.size || "auto",
          references: [source],
          photoRecipe: frozen,
          generationParams,
          items: outputItems,
        },
        createEcommerceExecutor(accountBridge),
      );
      const first = idPhotoJobs.getSnapshot().batches.find((b) => b.id === id)
        ?.items[0];
      if (first) setSelected(first.id);
      setMessage(
        `已创建 ${outputCount} 张候选任务，按顺序生成，每张分别计费。`,
      );
    });
  const save = (kind: "photo" | "print") =>
    void run(async () => {
      if (!previewSource || editReady !== selected)
        throw new Error("请先选择已完成的照片。");
      if (exportErrors.length) throw new Error(exportErrors[0]);
      const blob =
        kind === "photo"
          ? await exportPhoto(previewSource, exportRecipe, crop)
          : await printPhoto(
              previewSource,
              exportRecipe,
              crop,
              paper,
              margin,
              gap,
              lines,
            );
      const name =
        kind === "photo"
          ? `证件照-${dimensions.width}x${dimensions.height}-${exportRecipe.dpi}dpi.${exportRecipe.format === "jpeg" ? "jpg" : "png"}`
          : `证件照-${paper === "a4" ? "A4" : "六寸"}打印包.zip`;
      let result = "saved";
      if (kind === "photo" && accountBridge?.imageAction)
        result = await accountBridge.imageAction("save", blob, name);
      else if (kind === "print" && accountBridge?.saveMedia)
        result = await accountBridge.saveMedia(blob, name, "archive");
      else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        result = "download";
      }
      setMessage(
        result === "cancelled"
          ? "已取消保存。"
          : result === "download"
            ? "已交给浏览器下载，请检查下载目录。"
            : `已保存${kind === "photo" ? ` · ${(blob.size / 1024).toFixed(1)} KB` : "打印包（PDF、JPG、单张照片）"}。`,
      );
    });
  function chooseSize(id: string, exporting = false) {
    const size = PHOTO_SIZES.find((s) => s.id === id)!;
    const changes =
      id === "custom"
        ? { sizeId: id }
        : {
            sizeId: id,
            unit: "mm" as const,
            width: size.width,
            height: size.height,
          };
    if (exporting) patchExport(changes);
    else patch(changes);
  }

  return (
    <section
      className="idp-workbench"
      aria-label="证件照工作台"
      onPaste={(event) => {
        if ((event.target as HTMLElement).closest("input,textarea")) return;
        const files = Array.from(event.clipboardData.files);
        if (files.length) {
          event.preventDefault();
          importFiles(files);
        }
      }}
    >
      <header className="idp-header">
        <div className="idp-title">
          <span className="idp-logo">
            <ContactRound size={23} />
          </span>
          <div>
            <h1>证件照</h1>
            <p>选好规格，轻松制作一张好照片</p>
          </div>
        </div>
        <div className="idp-header-note">
          <span className="idp-dot" />
          AI 人像制作 <span>·</span> 本机保存
        </div>
      </header>
      {state.skipped > 0 && <p role="status">部分历史记录读取失败，原记录已保留。</p>}
      {(error || draftError || state.storageError) && (
        <div className="idp-alert" role="alert">
          {error || draftError || state.storageError}
          <button aria-label="关闭错误提示" onClick={() => setError("")}>
            <X size={14} />
          </button>
        </div>
      )}
      {message && (
        <div className="idp-message" role="status">
          {message}
          <button aria-label="关闭提示" onClick={() => setMessage("")}>
            <X size={14} />
          </button>
        </div>
      )}
      <div
        className="idp-layout"
        ref={sidebar.rootRef}
        data-sidebar={sidebar.collapsed ? "collapsed" : "open"}
        data-resizing={sidebar.resizing || undefined}
        style={{ "--ec-sidebar-width": `${sidebar.width}px` } as CSSProperties}
      >
        <aside className="idp-controls" aria-label="制作设置">
          <div className="idp-sidebar-heading">
            <span>制作设置</span>
            <button
              type="button"
              className="idp-text-button"
              onClick={sidebar.toggle}
              aria-label={sidebar.collapsed ? "展开制作设置" : "收起制作设置"}
              aria-expanded={!sidebar.collapsed}
              aria-controls="idp-sidebar-content"
              title={sidebar.collapsed ? "展开制作设置" : "收起制作设置"}
            >
              {sidebar.collapsed ? (
                <PanelLeftOpen size={18} />
              ) : (
                <PanelLeftClose size={18} />
              )}
            </button>
          </div>
          <div
            id="idp-sidebar-content"
            className="idp-sidebar-content"
            hidden={sidebar.collapsed}
          >
            <div className="idp-scroll">
              <section className="idp-section">
                <h2>
                  <span>01</span> 上传人物照片
                </h2>
                <div
                  className={`idp-upload ${source ? "has-photo" : ""}`}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    importFiles(Array.from(e.dataTransfer.files));
                  }}
                >
                  {source ? (
                    <>
                      <img src={sourceUrl} alt="当前人物原图" />
                      <div>
                        <strong>人物原图</strong>
                        <p>已导入</p>
                        <button
                          disabled={working || !loaded}
                          onClick={() => uploadRef.current?.click()}
                        >
                          更换照片
                        </button>
                        <button
                          className="idp-danger-text"
                          disabled={working || !loaded}
                          onClick={() => {
                            setSource(undefined);
                            setSelected("original");
                          }}
                        >
                          移除
                        </button>
                      </div>
                    </>
                  ) : (
                    <button
                      className="idp-upload-button"
                      disabled={working || !loaded}
                      onClick={() => uploadRef.current?.click()}
                    >
                      <Upload size={25} />
                      <strong>点击上传或拖入照片</strong>
                      <small>JPG / PNG / WebP · 支持粘贴</small>
                    </button>
                  )}
                  <input
                    ref={uploadRef}
                    className="idp-hidden"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    aria-label="上传人物照片"
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      e.target.value = "";
                      if (files.length) importFiles(files);
                    }}
                  />
                </div>
                <p className="idp-hint">请使用清晰、完整的单人正面照。</p>
              </section>
              <section className="idp-section">
                <h2>
                  <span>02</span> 用途与尺寸
                </h2>
                <label>
                  照片用途
                  <select
                    value={recipe.purpose}
                    onChange={(e) =>
                      patch({
                        purpose: e.target.value,
                        ...(e.target.value === "child"
                          ? { age: "child" as const }
                          : {}),
                      })
                    }
                  >
                    {PURPOSES.map((p) => (
                      <option value={p.id} key={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <p
                  className={`idp-hint ${purpose.strict ? "idp-rule-note" : ""}`}
                >
                  {purpose.note}
                </p>
                <input
                  className="idp-search"
                  aria-label="搜索照片尺寸"
                  placeholder="搜索寸照或毫米尺寸…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <div
                  className="idp-size-grid"
                  role="group"
                  aria-label="常用尺寸"
                >
                  {PHOTO_SIZES.filter((s) =>
                    `${s.name} ${s.width} ${s.height}`.includes(query),
                  ).map((s) => (
                    <button
                      key={s.id}
                      aria-pressed={recipe.sizeId === s.id}
                      onClick={() => chooseSize(s.id)}
                    >
                      <strong>{s.name}</strong>
                      <small>
                        {s.id === "custom"
                          ? "毫米 / 像素"
                          : `${s.width} × ${s.height} mm`}
                      </small>
                    </button>
                  ))}
                </div>
                <details
                  className="idp-size-details"
                  open={recipe.sizeId === "custom" || undefined}
                >
                  <summary>
                    自定义尺寸与分辨率 <small>{recipe.dpi} DPI</small>
                  </summary>
                  <div className="idp-three">
                    <label>
                      宽
                      <input
                        aria-label="照片宽度"
                        type="number"
                        min="1"
                        value={recipe.width}
                        onChange={(e) =>
                          patch({
                            width: Number(e.target.value),
                            sizeId: "custom",
                          })
                        }
                      />
                    </label>
                    <label>
                      高
                      <input
                        aria-label="照片高度"
                        type="number"
                        min="1"
                        value={recipe.height}
                        onChange={(e) =>
                          patch({
                            height: Number(e.target.value),
                            sizeId: "custom",
                          })
                        }
                      />
                    </label>
                    <label>
                      单位
                      <select
                        aria-label="尺寸单位"
                        value={recipe.unit}
                        onChange={(e) => {
                          const v = e.target.value as "mm" | "px";
                          const d =
                            v === "px"
                              ? photoDimensions(recipe)
                              : photoMillimeters(recipe);
                          patch({
                            unit: v,
                            width: Math.round(d.width * 100) / 100,
                            height: Math.round(d.height * 100) / 100,
                            sizeId: "custom",
                          });
                        }}
                      >
                        <option value="mm">毫米</option>
                        <option value="px">像素</option>
                      </select>
                    </label>
                  </div>
                  <label>
                    分辨率 DPI
                    <select
                      value={recipe.dpi}
                      onChange={(e) => patch({ dpi: Number(e.target.value) })}
                    >
                      {[72, 150, 300, 600].map((v) => (
                        <option key={v} value={v}>
                          {v} DPI
                        </option>
                      ))}
                    </select>
                  </label>
                </details>
                <p className="idp-hint">
                  {photoDimensions(recipe).width} ×{" "}
                  {photoDimensions(recipe).height} px ·
                  寸照为通用参考，以接收方实际要求为准。
                </p>
              </section>
              <section className="idp-section">
                <h2>
                  <span>03</span> 背景与服装
                </h2>
                <p className="idp-hint">应用于下次生成，原图及已有结果不变。</p>
                <div
                  className="idp-swatches"
                  role="group"
                  aria-label="背景颜色"
                >
                  {BACKGROUNDS.map((bg) => (
                    <button
                      key={bg.value}
                      aria-label={`${bg.name}背景`}
                      aria-pressed={recipe.background === bg.value}
                      onClick={() => patch({ background: bg.value })}
                    >
                      <span style={{ background: bg.value }}>
                        {recipe.background === bg.value && <Check size={15} />}
                      </span>
                      <small>{bg.name}</small>
                    </button>
                  ))}
                  <label className="idp-custom-color">
                    <input
                      type="color"
                      aria-label="自定义背景颜色"
                      value={recipe.background}
                      onChange={(e) => patch({ background: e.target.value })}
                    />
                    <small>自定义</small>
                  </label>
                </div>
                <label>
                  <span>
                    <Shirt size={14} /> 服装样式
                  </span>
                  <select
                    value={recipe.outfit}
                    onChange={(e) => patch({ outfit: e.target.value })}
                  >
                    {OUTFITS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </label>
                {recipe.outfit !== "original" && (
                  <>
                    <label>
                      服装颜色
                      <select
                        value={recipe.clothingColor}
                        onChange={(e) =>
                          patch({ clothingColor: e.target.value })
                        }
                      >
                        {[
                          "深蓝",
                          "黑色",
                          "深灰",
                          "白色",
                          "米色",
                          "浅蓝",
                          "保留原有配色",
                        ].map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      衣领 / 领带 / 服装细节
                      <input
                        maxLength={200}
                        placeholder="例如：白衬衫、细领带，不添加胸针"
                        value={recipe.clothingDetail}
                        onChange={(e) =>
                          patch({ clothingDetail: e.target.value })
                        }
                      />
                    </label>
                    <p className="idp-hint">
                      AI
                      换装可能改变颈部或脸部细节，请对照原图。证件用途须确认是否允许编辑。
                    </p>
                  </>
                )}
              </section>
              <details className="idp-section">
                <summary>
                  <ScanFace size={15} /> 人像与构图
                </summary>
                <div className="idp-two">
                  <label>
                    年龄
                    <select
                      value={recipe.age}
                      onChange={(e) =>
                        patch({ age: e.target.value as PhotoRecipe["age"] })
                      }
                    >
                      <option value="original">保留真实年龄</option>
                      <option value="child">儿童</option>
                      <option value="infant">婴幼儿</option>
                    </select>
                  </label>
                  <label>
                    表情
                    <select
                      value={recipe.expression}
                      onChange={(e) =>
                        patch({
                          expression: e.target
                            .value as PhotoRecipe["expression"],
                        })
                      }
                    >
                      <option value="neutral">自然闭嘴</option>
                      <option value="soft">轻微微笑</option>
                    </select>
                  </label>
                </div>
                <label>
                  修饰
                  <select
                    value={recipe.retouch}
                    onChange={(e) =>
                      patch({
                        retouch: e.target.value as PhotoRecipe["retouch"],
                      })
                    }
                  >
                    <option value="none">保留真实肤质</option>
                    <option value="natural">自然光线 / 肤质优化</option>
                  </select>
                </label>
                <label>
                  头部高度占比 <output>{recipe.headPercent}%</output>
                  <input
                    type="range"
                    min="45"
                    max="75"
                    value={recipe.headPercent}
                    onChange={(e) =>
                      patch({ headPercent: Number(e.target.value) })
                    }
                  />
                </label>
                <label>
                  头顶留白 <output>{recipe.topPercent}%</output>
                  <input
                    type="range"
                    min="3"
                    max="15"
                    value={recipe.topPercent}
                    onChange={(e) =>
                      patch({ topPercent: Number(e.target.value) })
                    }
                  />
                </label>
                <p className="idp-hint">
                  比例是生成指导，模型未必精确遵循；生成后对照辅助线手动裁切。
                </p>
                <label>
                  补充要求
                  <textarea
                    maxLength={1500}
                    rows={3}
                    placeholder="填写实际衣着、背景、构图要求；不要填写证件号码。"
                    value={recipe.notes}
                    onChange={(e) => patch({ notes: e.target.value })}
                  />
                </label>
              </details>
              <section className="idp-section">
                <h2>
                  <span>04</span> 生成模型
                </h2>
                <label>
                  图片模型
                  <select
                    aria-label="证件照生成模型"
                    value={
                      selectedModel
                        ? ecommerceModelSelectionKey(selectedModel)
                        : ""
                    }
                    onChange={(e) => {
                      setModel(e.target.value);
                      setParameters({});
                    }}
                  >
                    <option value="" disabled>
                      {model ? "原模型不可用，请重新选择" : "选择图片模型"}
                    </option>
                    {models.map((m) => (
                      <option
                        key={ecommerceModelSelectionKey(m)}
                        value={ecommerceModelSelectionKey(m)}
                      >
                        {m.label}
                        {m.sourceProfileName ? ` · ${m.sourceProfileName}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="idp-hint">请选择支持参考图编辑的图片模型。</p>
                <button className="idp-text-button" onClick={onOpenSettings}>
                  <Settings2 size={13} />
                  打开创作配置
                </button>
                <details className="idp-model-details">
                  <summary>模型生成参数</summary>
                  {modelParameters.map((p) => (
                    <label key={p.id}>
                      {p.label}
                      <select
                        value={generationParams[p.id] || ""}
                        onChange={(e) =>
                          setParameters((v) => ({
                            ...v,
                            [p.id]: e.target.value,
                          }))
                        }
                      >
                        {p.options?.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <p className="idp-hint">
                    模型生成尺寸与最终证件照导出尺寸分别设置。
                  </p>
                </details>
              </section>
              <PhotoPlans
                mode={outputMode}
                onMode={setOutputMode}
                plans={plans}
                onChange={(next) => {
                  setPlans(next);
                  if (!next.some((p) => p.id === editingPlanId))
                    setEditingPlanId("");
                }}
                recipe={recipe}
                count={count}
                onCount={setCount}
                editingId={editingPlanId}
                error={outputError}
                onAdd={(changes = {}, name) => {
                  const next = { ...recipe, ...changes };
                  const errors = validateRecipe(next);
                  if (errors.length) {
                    setError(errors[0]);
                    return;
                  }
                  if (plans.length >= MAX_PHOTO_PLANS) return;
                  const id = crypto.randomUUID();
                  const number =
                    Math.max(
                      0,
                      ...plans.map(
                        (p) => Number(p.name.match(/^方案 (\d+)/)?.[1]) || 0,
                      ),
                    ) + 1;
                  setPlans((current) => [
                    ...current,
                    {
                      id,
                      name: `方案 ${number}${name ? ` · ${name}` : ""}`,
                      recipe: structuredClone(next),
                      count,
                      enabled: true,
                    },
                  ]);
                  setMessage("方案已添加。各方案的尺寸、底色和服装独立保存。");
                }}
                onEdit={(plan) => {
                  setRecipe(structuredClone(plan.recipe));
                  setCount(plan.count);
                  setEditingPlanId(plan.id);
                  sidebar.restore();
                  setMessage(
                    `正在编辑 ${plan.name}，调整上方设置后点击“保存到正在编辑的方案”。`,
                  );
                }}
                onUpdate={() => {
                  if (validation.length) {
                    setError(validation[0]);
                    return;
                  }
                  setPlans((current) =>
                    current.map((p) =>
                      p.id === editingPlanId
                        ? {
                            ...p,
                            name: p.name.replace(/ · .*/, ""),
                            recipe: structuredClone(recipe),
                            count,
                          }
                        : p,
                    ),
                  );
                  setEditingPlanId("");
                  setMessage("方案设置已更新。");
                }}
              />
            </div>
            <footer className="idp-generate">
              <p>点击生成会将照片发送到所选模型服务，按配置计费。</p>
              {validation[0] && <p className="idp-invalid">{validation[0]}</p>}
              <button
                className="idp-primary"
                disabled={
                  !loaded ||
                  !source ||
                  working ||
                  !!state.activeId ||
                  !!outputError ||
                  !!draftError ||
                  !!state.storageError ||
                  !!validation.length ||
                  !plan
                }
                onClick={generate}
              >
                {working ? (
                  <LoaderCircle size={16} className="idp-spin" />
                ) : (
                  <Sparkles size={16} />
                )}
                生成 {outputCount} 张证件照
              </button>
              {state.activeId && (
                <button
                  className="idp-text-button"
                  onClick={() => idPhotoJobs.pause()}
                >
                  停止等待 / 暂停后续生成
                </button>
              )}
              {state.activeId && (
                <p>已提交请求仍可能计费；暂停不会自动退款。</p>
              )}
            </footer>
          </div>
          <div className="idp-sidebar-resizer" {...sidebar.separatorProps}>
            <span className="idp-sidebar-grip" aria-hidden="true">
              <GripVertical size={16} />
            </span>
          </div>
        </aside>
        <main className="idp-main">
          <div className="idp-preview-bar">
            <div>
              <strong>
                {selected === "original"
                  ? "原图构图"
                  : selectedItem?.label || "照片预览"}
              </strong>
              <small>
                {selected === "original"
                  ? "可直接裁切导出，也可使用 AI 制作"
                  : `${selectedBatch?.modelRef.modelId || ""} · 保留模型原图`}
              </small>
            </div>
            <div className="idp-inline">
              <button aria-pressed={guides} onClick={() => setGuides(!guides)}>
                <ScanFace size={14} />
                辅助线
              </button>
              {output && (
                <button
                  aria-pressed={compare}
                  onClick={() => setCompare(!compare)}
                >
                  对比原图
                </button>
              )}
            </div>
          </div>
          <div className="idp-stage">
            {previewSource ? (
              <div
                className={`idp-comparison ${compare && output ? "is-comparing" : ""}`}
              >
                {compare && output && (
                  <div className="idp-compare-original">
                    <img src={originalUrl} alt="生成时使用的原图" />
                    <span>原图</span>
                  </div>
                )}
                <PhotoCanvas
                  blob={previewSource}
                  recipe={exportErrors.length ? DEFAULT_RECIPE : exportRecipe}
                  crop={crop}
                  guides={guides}
                  onError={setError}
                />
              </div>
            ) : (
              <div className="idp-empty">
                {selectedItem?.status === "running" ? (
                  <div className="idp-making" role="status" aria-live="polite">
                    <div className="idp-making-portrait">
                      {originalUrl && (
                        <img src={originalUrl} alt="本次制作的参考照片" />
                      )}
                      <span>
                        <LoaderCircle size={15} className="idp-spin" /> 制作中
                      </span>
                    </div>
                    <div className="idp-making-copy">
                      <span className="idp-eyebrow">AI 证件照</span>
                      <h2>正在制作证件照</h2>
                      <p>
                        {
                          imageStageLabels[
                            selectedItem.attempts.at(-1)?.stage || "preparing"
                          ]
                        }
                      </p>
                      <div className="idp-making-line" aria-hidden="true">
                        <i />
                      </div>
                      <small>完成后自动保存，可先去其他页面。</small>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="idp-empty-card">
                      <ContactRound size={64} strokeWidth={1} />
                    </div>
                    <h2>
                      {selectedItem ? "等待照片结果" : "让每一张照片，都合适"}
                    </h2>
                    <p>
                      {selectedItem?.error ||
                        (selectedItem
                          ? "任务尚未完成。可在下方记录中查看状态。"
                          : "上传一张清晰的正面照片，选择尺寸与服装。")}
                    </p>
                    {!selectedItem && (
                      <button
                        className="idp-secondary"
                        disabled={!loaded || working}
                        onClick={() => uploadRef.current?.click()}
                      >
                        <ImagePlus size={16} />
                        选择照片
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
          {previewSource && (
            <div className="idp-crop-controls">
              <label>
                缩放{" "}
                <input
                  aria-label="裁切缩放"
                  type="range"
                  min="1"
                  max="3"
                  step="0.01"
                  value={crop.zoom}
                  onChange={(e) =>
                    setCrop((c) => ({ ...c, zoom: Number(e.target.value) }))
                  }
                />
              </label>
              <label>
                水平{" "}
                <input
                  aria-label="裁切水平位置"
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={crop.x}
                  onChange={(e) =>
                    setCrop((c) => ({ ...c, x: Number(e.target.value) }))
                  }
                />
              </label>
              <label>
                垂直{" "}
                <input
                  aria-label="裁切垂直位置"
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={crop.y}
                  onChange={(e) =>
                    setCrop((c) => ({ ...c, y: Number(e.target.value) }))
                  }
                />
              </label>
              <label>
                旋转{" "}
                <input
                  aria-label="裁切旋转"
                  type="range"
                  min="-10"
                  max="10"
                  step="0.1"
                  value={crop.rotation}
                  onChange={(e) =>
                    setCrop((c) => ({ ...c, rotation: Number(e.target.value) }))
                  }
                />
              </label>
              <button
                aria-label="重置裁切"
                onClick={() => setCrop({ ...DEFAULT_CROP })}
              >
                <RotateCcw size={15} />
              </button>
            </div>
          )}
          <section className="idp-history" aria-label="证件照历史">
            <div className="idp-history-heading">
              <h2>
                <History size={15} />
                制作记录 <small>已加载 {batches.length} 组 · 本机保存</small>
              </h2>
              {batches.length > 0 && (
                <select
                  aria-label="切换制作记录"
                  value={historyBatch?.id || ""}
                  onChange={(event) => {
                    setHistoryBatchId(event.target.value);
                    const batch = batches.find(
                      (b) => b.id === event.target.value,
                    );
                    if (batch?.items[0]) setSelected(batch.items[0].id);
                  }}
                >
                  {batches.map((batch, index) => (
                    <option key={batch.id} value={batch.id}>
                      {index === 0
                        ? "最近制作"
                        : new Date(batch.createdAt).toLocaleString("zh-CN", {
                            month: "numeric",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}{" "}
                      · {batch.items.length} 张
                    </option>
                  ))}
                </select>
              )}
            </div>
            {state.more?.includes("id-photo") && (
              <button type="button" disabled={state.paging} onClick={() => void idPhotoJobs.loadMore("id-photo")}>
                {state.paging ? "正在读取…" : "加载更早的制作记录"}
              </button>
            )}
            <div className="idp-history-list">
              {source && (
                <button
                  className="idp-history-thumb"
                  aria-pressed={selected === "original"}
                  onClick={() => setSelected("original")}
                >
                  <Thumb blob={source} label="原图" />
                  <span>原图</span>
                </button>
              )}
              {!batches.length && (
                <p className="idp-hint">
                  生成结果会显示在这里。关闭应用后保留，未完成任务不会自动重新计费生成。
                </p>
              )}
              {(historyBatch ? [historyBatch] : []).map((batch) => (
                <div key={batch.id} className="idp-batch">
                  <div className="idp-batch-heading">
                    <small>
                      已完成{" "}
                      {
                        batch.items.filter((item) => item.status === "complete")
                          .length
                      }{" "}
                      / {batch.items.length}
                    </small>
                    <button
                      disabled={!!state.activeId || working}
                      aria-label={`删除记录 ${batch.title}`}
                      onClick={() => setDeleting(batch.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <div className="idp-batch-items">
                    {batch.items.map((item, index) => (
                      <div key={item.id}>
                        <button
                          className="idp-history-thumb"
                          aria-pressed={selected === item.id}
                          onClick={() => setSelected(item.id)}
                        >
                          {item.image ? (
                            <Thumb blob={item.image} label={item.label} />
                          ) : (
                            <div
                              className={`idp-pending-thumb is-${item.status}`}
                              aria-hidden="true"
                            >
                              {item.status === "running" ? (
                                <LoaderCircle size={22} className="idp-spin" />
                              ) : (
                                <span>
                                  {String(index + 1).padStart(2, "0")}
                                </span>
                              )}
                            </div>
                          )}
                          <span title={item.label}>{item.label}</span>
                          <small>
                            {
                              {
                                pending: "待生成",
                                running: "生成中",
                                complete: "已保存",
                                failed: "失败",
                                unknown: "待核对",
                              }[item.status]
                            }
                          </small>
                        </button>
                        {item.duplicateOf && (
                          <small className="idp-hint">与另一候选相同</small>
                        )}
                        {item.status !== "complete" &&
                          item.status !== "running" && (
                            <button
                              className="idp-retry"
                              disabled={!!state.activeId || working}
                              onClick={() =>
                                void run(async () => {
                                  if (
                                    !item.image &&
                                    !item.resultUrl &&
                                    item.status !== "pending"
                                  ) {
                                    if (
                                      !window.confirm(
                                        "这会重新提交模型请求并可能再次计费。请先核对原调用是否已完成，确定重试？",
                                      )
                                    )
                                      return;
                                  }
                                  await idPhotoJobs.resume(
                                    batch.id,
                                    createEcommerceExecutor(accountBridge),
                                    owner,
                                    item.id,
                                  );
                                  setSelected(item.id);
                                })
                              }
                            >
                              {item.image || item.resultUrl
                                ? "取回 / 保存结果"
                                : item.status === "pending"
                                  ? "生成此张"
                                  : "确认后重试"}
                            </button>
                          )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </main>
        <aside className="idp-export" aria-label="导出设置">
          <h2>
            <SlidersHorizontal size={16} />
            成品与导出
          </h2>
          <div className="idp-output-spec">
            <strong>
              {dimensions.width} <span>×</span> {dimensions.height}
            </strong>
            <small>像素 · {exportRecipe.dpi} DPI</small>
            <p>
              {millimeters.width.toFixed(1)} × {millimeters.height.toFixed(1)}{" "}
              mm
            </p>
          </div>
          {selected !== "original" && (
            <details>
              <summary>调整成品尺寸</summary>
              <label>
                导出尺寸单位
                <select
                  value={exportRecipe.unit}
                  onChange={(e) => {
                    const unit = e.target.value as "mm" | "px";
                    const dimensions =
                      unit === "px"
                        ? photoDimensions(exportRecipe)
                        : photoMillimeters(exportRecipe);
                    patchExport({
                      unit,
                      sizeId: "custom",
                      width: Math.round(dimensions.width * 100) / 100,
                      height: Math.round(dimensions.height * 100) / 100,
                    });
                  }}
                >
                  <option value="mm">毫米</option>
                  <option value="px">像素</option>
                </select>
              </label>
              <label>
                尺寸
                <select
                  value={exportRecipe.sizeId}
                  onChange={(e) => chooseSize(e.target.value, true)}
                >
                  {PHOTO_SIZES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="idp-two">
                <label>
                  宽 ({exportRecipe.unit})
                  <input
                    aria-label="导出宽度"
                    type="number"
                    value={exportRecipe.width}
                    onChange={(e) =>
                      patchExport({
                        width: Number(e.target.value),
                        sizeId: "custom",
                      })
                    }
                  />
                </label>
                <label>
                  高 ({exportRecipe.unit})
                  <input
                    aria-label="导出高度"
                    type="number"
                    value={exportRecipe.height}
                    onChange={(e) =>
                      patchExport({
                        height: Number(e.target.value),
                        sizeId: "custom",
                      })
                    }
                  />
                </label>
              </div>
              <label>
                DPI
                <select
                  value={exportRecipe.dpi}
                  onChange={(e) => patchExport({ dpi: Number(e.target.value) })}
                >
                  {[72, 150, 300, 600].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            </details>
          )}
          <label>
            文件格式
            <select
              value={exportRecipe.format}
              onChange={(e) => {
                const value = e.target.value as PhotoRecipe["format"];
                if (selected === "original") patch({ format: value });
                else patchExport({ format: value });
              }}
            >
              <option value="jpeg">JPG · 报名 / 打印</option>
              <option value="png">PNG · 无损图片</option>
            </select>
          </label>
          <details className="idp-export-extra">
            <summary>
              文件大小限制{" "}
              <small>
                {exportRecipe.minKB || exportRecipe.maxKB ? "已设置" : "不限"}
              </small>
            </summary>
            <div className="idp-two">
              <label>
                最小 KB
                <input
                  type="number"
                  min="0"
                  value={exportRecipe.minKB}
                  onChange={(e) =>
                    selected === "original"
                      ? patch({ minKB: Number(e.target.value) })
                      : patchExport({ minKB: Number(e.target.value) })
                  }
                />
              </label>
              <label>
                最大 KB
                <input
                  type="number"
                  min="0"
                  value={exportRecipe.maxKB}
                  onChange={(e) =>
                    selected === "original"
                      ? patch({ maxKB: Number(e.target.value) })
                      : patchExport({ maxKB: Number(e.target.value) })
                  }
                />
              </label>
            </div>
            <p className="idp-hint">
              0 表示不限。JPG 会在画质下限内压缩；无法满足时明确提示。
            </p>
          </details>
          <details className="idp-review">
            <summary>
              导出前检查 <small>{review.length}/4</small>
            </summary>
            {[
              "五官、年龄与本人一致",
              "头顶、下巴与双肩完整",
              "服装、背景符合接收方要求",
              "清晰度与眼镜反光可接受",
            ].map((text) => (
              <label key={text}>
                <input
                  type="checkbox"
                  checked={review.includes(text)}
                  onChange={(e) =>
                    setReview((v) =>
                      e.target.checked
                        ? [...v, text]
                        : v.filter((x) => x !== text),
                    )
                  }
                />
                {text}
              </label>
            ))}
            <p className="idp-hint">人工核对清单，非自动检测或官方审核。</p>
          </details>
          {exportErrors[0] && <p className="idp-invalid">{exportErrors[0]}</p>}
          <button
            className="idp-primary"
            disabled={
              !previewSource ||
              working ||
              editReady !== selected ||
              !!exportErrors.length
            }
            onClick={() => save("photo")}
          >
            <Download size={15} />
            导出电子照
          </button>
          <details className="idp-print">
            <summary>
              <Printer size={14} />
              打印排版
            </summary>
            <label>
              纸张
              <select
                value={paper}
                onChange={(e) => setPaper(e.target.value as "six" | "a4")}
              >
                <option value="six">六寸 · 152.4 × 101.6 mm</option>
                <option value="a4">A4 · 210 × 297 mm</option>
              </select>
            </label>
            <div className="idp-two">
              <label>
                边距 mm
                <input
                  type="number"
                  min="0"
                  max="20"
                  value={margin}
                  onChange={(e) => setMargin(Number(e.target.value))}
                />
              </label>
              <label>
                间距 mm
                <input
                  type="number"
                  min="0"
                  max="20"
                  value={gap}
                  onChange={(e) => setGap(Number(e.target.value))}
                />
              </label>
            </div>
            <label className="idp-checkbox">
              <input
                type="checkbox"
                checked={lines}
                onChange={(e) => setLines(e.target.checked)}
              />
              添加裁切线
            </label>
            <p className="idp-hint">
              {sheetError ||
                `每页 ${sheetCount} 张 · 包含 PDF、300 DPI JPG 与单张照片。打印请选择 100% 实际尺寸。`}
            </p>
            <button
              className="idp-secondary"
              disabled={
                !previewSource ||
                working ||
                editReady !== selected ||
                !!exportErrors.length ||
                !!sheetError
              }
              onClick={() => save("print")}
            >
              <Printer size={15} />
              导出打印包
            </button>
          </details>
          <p className="idp-disclaimer">
            AI
            可能改变人物细节。生成结果不保证通过身份证、护照或考试审核；若要求未编辑原照，请使用原图裁切或指定采集服务。
          </p>
        </aside>
      </div>
      {deleting && (
        <div className="idp-dialog-backdrop">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="删除制作记录"
            className="idp-dialog"
          >
            <h2>删除这组照片？</h2>
            <p>
              会删除这组任务、保存的原图副本、结果及裁切设置。当前草稿和已导出的文件不受影响。
            </p>
            <div className="idp-inline">
              <button autoFocus onClick={() => setDeleting("")}>
                取消
              </button>
              <button
                className="idp-primary"
                disabled={working || !!state.activeId}
                onClick={() =>
                  void run(async () => {
                    const batch = batches.find((b) => b.id === deleting);
                    if (batch)
                      await removePhotoHistory(
                        batch.id,
                        batch.items.map((i) => i.id),
                      );
                    setDeleting("");
                    setSelected("original");
                  })
                }
              >
                删除记录
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
