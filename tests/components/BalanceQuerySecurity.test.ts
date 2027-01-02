import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const template = readFileSync(
  "src-tauri/src/commands/balance_query.js",
  "utf8",
);
function run(
  origin: string,
  path = "/reseller/",
  names = ["api_key"],
  iframe = false,
) {
  const writes: string[] = [];
  let clicks = 0;
  class Input {
    type = "text";
    disabled = false;
    readOnly = false;
    placeholder = "";
    id = "";
    constructor(public name: string) {}
    set value(value: string) {
      writes.push(value);
    }
    getClientRects() {
      return [1];
    }
    getAttribute() {
      return "";
    }
    dispatchEvent() {}
    click() {
      clicks++;
    }
  }
  const window = { HTMLInputElement: Input, top: {}, self: {} };
  if (!iframe) window.self = window.top;
  const script = template
    .replace(/__ORIGIN__/g, JSON.stringify("https://api.tu-zi.com"))
    .replace(/__PATH__/g, JSON.stringify("/reseller/"))
    .replace(/__KEY__/g, JSON.stringify("synthetic-only-key"));
  vm.runInNewContext(script, {
    window,
    location: { origin, pathname: path },
    document: { querySelectorAll: () => names.map((name) => new Input(name)) },
    Event: class {},
    setTimeout() {},
  });
  return { writes, clicks };
}
describe("balance query credential script", () => {
  it("fills only a recognized key field at the exact destination without submitting", () => {
    expect(run("https://api.tu-zi.com")).toEqual({
      writes: ["synthetic-only-key"],
      clicks: 0,
    });
  });
  it("never fills a different origin, path, iframe, arbitrary field or ambiguous form", () => {
    for (const result of [
      run("https://other.example"),
      run("https://api.tu-zi.com", "/other"),
      run("https://api.tu-zi.com", "/reseller/", ["api_key"], true),
      run("https://api.tu-zi.com", "/reseller/", ["username"]),
      run("https://api.tu-zi.com", "/reseller/", ["api_key", "api_key"]),
    ])
      expect(result).toEqual({ writes: [], clicks: 0 });
  });
});
