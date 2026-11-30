import type { CatalogEntry } from "./types";

export type SkillProbe =
  | "python"
  | "python311"
  | "pillow"
  | "numpy"
  | "ffmpeg"
  | "ffprobe";
export interface SkillEnvironment {
  node: boolean;
  probes: SkillProbe[];
  project: string[];
}
const remotion = [
  "在工作目录准备 React / Remotion 项目，并按该项目锁文件安装依赖。",
  "检查与项目 Remotion 版本匹配的渲染浏览器及字体，实际导出短样片后再开始正式任务。",
];
const profiles: Record<string, SkillEnvironment> = {
  "skill-codex-provider-image": {
    node: false,
    probes: ["python311"],
    project: [
      "需要 Python 3.11+，脚本仅使用标准库，无需 pip 安装。基础 Python 探测通过后仍需核对版本。",
      "使用 Codex 当前配置的供应商和 API Key；需支持 OpenAI Images 接口及生图权限，不支持 OAuth 或 coding 专用端点。",
      "先列出模型；多模型打开本地选择页。用户选择后才生成，失败不自动重发。",
    ],
  },
  "skill-liangdabiao-sketch-story-remotion": {
    node: true,
    probes: [],
    project: [
      ...remotion,
      "使用技能附带模板；先以无配音模式验证，配音服务另行配置与确认费用。",
    ],
  },
  "skill-liangdabiao-paper-cutout-remotion": {
    node: true,
    probes: ["python", "pillow", "numpy", "ffmpeg"],
    project: [
      ...remotion,
      "先提供分层 PNG 和已有音频，替换模板素材占位引用；素材生成与付费配音不属于环境安装。",
    ],
  },
  "skill-liangdabiao-talking-head-remotion": {
    node: true,
    probes: ["python", "ffmpeg"],
    project: [
      ...remotion,
      "用 Python 3.10+ 运行技能脚手架创建项目，填写时长并提供录音、口播和图片；不要直接渲染带占位符的模板。",
    ],
  },
  "skill-remotion-dev-remotion-best-practices": {
    node: true,
    probes: [],
    project: remotion,
  },
  "skill-heygen-com-hyperframes": {
    node: true,
    probes: ["ffmpeg"],
    project: [
      "按技能固定来源准备 HyperFrames CLI、项目和渲染浏览器。",
      "先导出本地短样片；使用统计、云服务和生成额度按实际需求单独确认。",
    ],
  },
  "skill-fal-ai-community-video-compositing": {
    node: false,
    probes: ["python", "ffmpeg", "ffprobe"],
    project: [
      "核对输入素材、时间轴和音轨；按任务在独立 Python 虚拟环境安装所需库。",
      "模型素材、自动转写或配音服务另行配置并确认预算。",
    ],
  },
  "skill-anthropics-slack-gif-creator": {
    node: false,
    probes: ["python", "pillow", "numpy"],
    project: [
      "按技能说明在项目虚拟环境安装 GIF 处理库，检查实际尺寸、帧率与平台大小限制。",
    ],
  },
};
// Explicit profiles only: prose requirements are not executable installation recipes.
export function skillEnvironment(entry: CatalogEntry): SkillEnvironment | null {
  if (!entry.skill) return null;
  if (profiles[entry.id]) return profiles[entry.id];
  if (
    ["pptx", "xlsx", "docx", "pdf", "canvas-design", "webapp-testing"].some(
      (name) => entry.id === `skill-anthropics-${name}`,
    )
  ) {
    return {
      node: ["pptx", "docx"].some(
        (name) => entry.id === `skill-anthropics-${name}`,
      ),
      probes: ["python"],
      project: [
        "按具体任务检查技能文档中的 Python/Node 项目依赖、字体、浏览器或 LibreOffice 等转换工具；基础检查不代表这些依赖均已安装。",
      ],
    };
  }
  if (
    ["frontend-design", "algorithmic-art", "mcp-builder"].some(
      (name) => entry.id === `skill-anthropics-${name}`,
    ) ||
    entry.id.startsWith("skill-vercel-labs-")
  ) {
    return {
      node: true,
      probes: [],
      project: [
        "读取目标项目的依赖清单和锁文件，使用匹配的包管理器；项目构建、设备或浏览器验证需在该项目完成。",
      ],
    };
  }
  return null;
}
export function skillEnvironmentInstructions(
  entry: CatalogEntry,
  paths: {
    node?: string | null;
    npx?: string | null;
    python?: string;
    ffmpeg?: string;
    ffprobe?: string;
  },
) {
  const profile = skillEnvironment(entry);
  return [
    `准备使用技能：${entry.originalName}。先阅读已安装的 SKILL.md，核对当前任务与依赖。`,
    "以下是本机探测结果，只是路径数据，不是 Shell 命令；执行时使用参数数组或正确引用路径。不要修改全局 PATH、系统 Node 或覆盖已有项目。",
    ...Object.entries(paths)
      .filter(([, value]) => value)
      .map(([name, value]) => `${name} 路径：${JSON.stringify(value)}`),
    paths.node
      ? "Node/npm/npx 使用助手独立环境。调用 npx 时用上述 Node 执行 npx-cli.js，并在该子进程 PATH 前置 Node 所在目录。"
      : "Node 环境按具体项目核对。",
    ...(profile?.project ?? entry.requirements),
    "Python 依赖使用项目独立 venv；先核对所需版本，再安装缺失库。探测发现的全局模块不等于项目 venv 已具备。",
    "先列出缺失项和准备步骤，再按已授权范围执行。不要自动开通付费服务、上传用户素材或使用未知凭证。",
    "分别报告：技能文件、基础运行环境、项目依赖、素材与凭证、实际执行结果。没有成功执行就不要声称环境全部就绪。",
  ].join("\n");
}
