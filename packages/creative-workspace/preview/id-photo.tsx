import { createRoot } from "react-dom/client";
import { useState } from "react";
import { IdPhotoWorkbench } from "../src/id-photo/IdPhotoWorkbench";
const nativeFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = new URL(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url,
    location.href,
  );
  if (
    url.origin !== location.origin &&
    !["blob:", "data:"].includes(url.protocol)
  )
    return Promise.reject(new Error("本地预览未连接付费服务。"));
  return nativeFetch(input, init);
};
function Preview() {
  const [dark, setDark] = useState(false);
  return (
    <div
      className="creative-root"
      data-theme={dark ? "dark" : "light"}
      style={{
        height: "100vh",
        display: "flex",
        flexDirection: "column",
        fontFamily: "system-ui",
      }}
    >
      <div
        style={{
          background: dark ? "#182e27" : "#e9f2ef",
          color: dark ? "#ccdcd5" : "#36594b",
          fontSize: 12,
          padding: "9px 18px",
          display: "flex",
          justifyContent: "space-between",
        }}
      >
        <span>
          我的项目　 /　 自由画布　 /　 电商创作　 /　 <b>证件照</b>　
          ·　本地交互预览，未连接付费服务
        </span>
        <button onClick={() => setDark(!dark)}>
          切换{dark ? "浅色" : "深色"}
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <IdPhotoWorkbench
          onOpenSettings={() =>
            alert("此预览未连接模型。请在桌面应用「创作配置」中绑定模型。")
          }
        />
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Preview />);
