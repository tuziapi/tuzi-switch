export const balanceSyntheticKey = 'SYNTHETIC_BALANCE_WEBVIEW_ONLY';
export const balanceNavigationMarker = 'SYNTHETIC-BALANCE-NAVIGATION';
export const balanceExecutionMarker = 'SYNTHETIC-BALANCE-EXECUTED';
export const balanceRejectedHtml = `<!doctype html><title>Rejected destination</title>
<input name="api_key"><script>fetch('/${balanceExecutionMarker}');</script>`;

// Served exclusively by the existing offline TLS fixture for api.tu-zi.com.
export const balanceFixtureHtml = `<!doctype html><meta charset="utf-8"><title>Synthetic balance</title>
<script>window.submitted=0</script><form onsubmit="window.submitted++;return false">
<label>API Key <input name="api_key"></label><button>Query</button></form>
<iframe srcdoc='<input name="api_key">'></iframe>`;

export async function verifyBalanceWebview(page, browser, report) {
  const assert = (await import('node:assert/strict')).default;
  const key = balanceSyntheticKey;
  await page.evaluate(({key})=>window.__TAURI_INTERNALS__.invoke('open_webview_with_key',
    {url:'https://api.tu-zi.com/reseller/',key}), {key});
  let external;
  const deadline=Date.now()+30000;
  while (Date.now()<deadline && !external) {
    external=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().startsWith('https://api.tu-zi.com/reseller/'));
    if (!external) await new Promise(resolve=>setTimeout(resolve,200));
  }
  assert.ok(external,'Native balance WebView not discovered');
  try {
    await external.locator('input[name=api_key]').waitFor();
    await external.waitForFunction(expected=>document.querySelector('input[name=api_key]')?.value===expected,key);
    assert.equal(await external.evaluate(()=>window.submitted),0);
    assert.equal(await external.frameLocator('iframe').locator('input').inputValue(),'');
    const documentMarker = await external.evaluate(() => {
      window.syntheticDocumentMarker = crypto.randomUUID();
      return window.syntheticDocumentMarker;
    });
    for (const destination of ['https://api.github.com/SYNTHETIC-BALANCE-NAVIGATION',
      'https://api.tu-zi.com/reseller/?synthetic=1','https://api.tu-zi.com/SYNTHETIC-BALANCE-NAVIGATION']) {
      await external.evaluate(url=>{location.href=url;},destination).catch(()=>{});
      await new Promise(resolve=>setTimeout(resolve,500));
      assert.equal(external.url(),'https://api.tu-zi.com/reseller/');
      assert.equal(await external.evaluate(()=>window.syntheticDocumentMarker),documentMarker);
      assert.equal(await external.locator('input[name=api_key]').inputValue(),key);
    }
    // WebView2 may send a speculative GET before NavigationStarting is cancelled.
    // Verify document/credential isolation, not a network firewall guarantee.
    // https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2navigationstartingeventargs#get_cancel
    assert.ok(!report.requests.some(r=>r.path.includes(balanceExecutionMarker)));
    assert.ok(!report.requests.some(r=>r.syntheticBalanceKeyPresent));
    assert.ok(!report.creativeServerErrors?.length, 'All synthetic request bodies must be inspected');
    return {scope:'Actual installed Windows WebView2; offline trusted TLS fixture',
      namedFieldFilled:true,noAutomaticSubmit:true,noFrameFill:true,disallowedNavigationBlocked:true,
      originalDocumentPreserved:true,rejectedDocumentNotExecuted:true,syntheticKeyNotTransmitted:true,
      speculativeNavigationRequests:report.requests.filter(r=>r.path.includes(balanceNavigationMarker)).length};
  } finally {
    await external.close();
    await page.bringToFront();
  }
}
