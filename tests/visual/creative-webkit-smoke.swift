// macOS only. Run the local Vite fixtures on port 5379 with HMR disabled.
// Synthetic IPC and a nonpersistent website store. No installer is executed.
import AppKit
import WebKit

let rounds = Int(ProcessInfo.processInfo.environment["CREATIVE_QA_ROUNDS"] ?? "5") ?? 0
guard rounds > 0 else { exit(2) }

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let origin = "http://127.0.0.1:5379"
let config = WKWebViewConfiguration()
config.websiteDataStore = .nonPersistent()
let initScript = """
  window.qaErrors=[];
  window.qaUnexpectedRequests = [];
  window.qaHealthAttempts = 0;
  const originalFetch = window.fetch;
  window.fetch = function(input,...args) {
      const url = new URL(input instanceof Request ? input.url : input,location.href);
      if (url.origin !== location.origin && !['data:','blob:'].includes(url.protocol)) {
          if (url.hostname === 'apistatus.tu-zi.com' && url.pathname === '/api/history/aggregated') {
            window.qaHealthAttempts++;
        } else window.qaUnexpectedRequests.push(url.hostname);
          return Promise.reject(new Error('Offline fixture'));
      }
      return originalFetch.call(this,input,...args);
  };
  addEventListener("error",e=>{if(e.message) qaErrors.push(e.message.slice(0,120))});
  addEventListener("unhandledrejection",e=>qaErrors.push(String(e.reason).slice(0,120)));
  window.qaBtn=name=>[...document.querySelectorAll('button')].find(b=>b.getBoundingClientRect().width && (b.innerText.trim()===name||b.getAttribute('aria-label')===name));
  """
config.userContentController.addUserScript(
  WKUserScript(source: initScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
let size = NSRect(x: 0, y: 0, width: 1200, height: 800)
let window = NSWindow(contentRect: size, styleMask: [.borderless], backing: .buffered, defer: false)

window.setFrameOrigin(NSPoint(x: -16000, y: 0))

func pump() { RunLoop.current.run(until: Date().addingTimeInterval(0.04)) }
var ready = false
WKContentRuleListStore.default().compileContentRuleList(
  forIdentifier: "tuzi1213localqa",
  encodedContentRuleList:
    #"[{"trigger":{"url-filter":"^https?://.*","unless-domain":["127.0.0.1"]},"action":{"type":"block"}}]"#
) { rules, err in
  guard let rules = rules else {
    print(String(describing: err))
    exit(2)
  }
  config.userContentController.add(rules)
  ready = true
}
let deadline = Date().addingTimeInterval(15)
while !ready && Date() < deadline { pump() }
guard ready else {
  print("WebKit rule initialization timed out")
  exit(2)
}
let web = WKWebView(frame: size, configuration: config)
window.contentView = web
window.orderBack(nil)
func run(_ js: String) -> String {
  var result: String?
  web.evaluateJavaScript("String((()=>{" + js + "})())") { val, err in
    result = (val as? String) ?? "pending"
  }
  let deadline = Date().addingTimeInterval(4)
  while result == nil && Date() < deadline { pump() }
  return result ?? "timeout"
}
func wait(_ test: String, _ label: String) {
  let start = Date()
  while Date().timeIntervalSince(start) < 20 {
    if run("return Boolean(" + test + ")") == "true" {
      print(label, Int(Date().timeIntervalSince(start) * 1000), "ms")
      return
    }
    pump()
  }
  print(
    "FAILED", label,
    run(
      "return JSON.stringify([qaErrors,qaUnexpectedRequests,innerWidth,document.documentElement.scrollWidth])"
    ))
  exit(1)
}
func click(_ name: String) {
  wait("qaBtn('\(name)')", "button " + name)
  _ = run("qaBtn('\(name)').click()")
}
func load(_ path: String) { web.load(URLRequest(url: URL(string: origin + path)!)) }
load("/ui04.html?canvas=1&page=creative&media-qa=1")
wait("qaBtn('新建项目')", "project ready")
click("电商生图")
wait("document.querySelector('.ecommerce-workbench')", "commerce")
click("证件照")
wait("document.querySelector('.idp-workbench')", "photo")
click("我的项目")
let firstCanvas = Date()
click("新建项目")
wait("document.querySelector('.plait-board-container')", "canvas")
_ = run("qaBtn('不再提示')?.click()")
wait("!!window.__drawnixBoard", "board connected")
for _ in 1...rounds {
  click("电商生图")
  wait("document.querySelector('.ecommerce-workbench') && !window.__drawnixBoard", "board released")
  click("证件照")
  wait("document.querySelector('.idp-workbench')", "photo")
  click("自由画布")
  wait("document.querySelector('.plait-board-container') && !!window.__drawnixBoard", "canvas")
}
click("创作配置")
click("模型显示")
click("精简模型列表")
wait(
  "JSON.parse(localStorage.getItem('drawnix_settings')).modelVisibility.hideConfiguredModels",
  "saved")
wait(
  "!qaErrors.length && !qaUnexpectedRequests.length && document.documentElement.scrollWidth <= innerWidth",
  "creative layout")
let attempts = run("return qaHealthAttempts")
print("Blocked health requests", attempts)
// A long run can span multiple 15-second offline cooldowns.
guard let count = Int(attempts), count >= 1,
      count <= 1 + Int(Date().timeIntervalSince(firstCanvas) / 15) else { exit(1) }
load("/official-inapp-update.html?center=1")
click("查看更新")
click("下载更新")
click("后台下载")
wait(
  "qaBtn('重启并更新') && !qaErrors.length && !qaUnexpectedRequests.length && document.documentElement.scrollWidth <= innerWidth",
  "update ready")
print("WKWebView OK")
exit(0)
