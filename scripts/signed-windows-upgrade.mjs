// Exercise unchanged official-channel installers on a disposable Windows runner.
// Synthetic discovery/TLS is local; payload bytes and updater signatures are real.
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pair, verifyCandidateIdentity } from './signed-candidate-pair.mjs';
import { verifyInstalledProxy } from './proxy-security-windows.mjs';
import { balanceFixtureHtml, balanceRejectedHtml, balanceNavigationMarker, balanceSyntheticKey, verifyBalanceWebview } from './balance-webview-check.mjs';
import { verifySignature } from './updater-assets.mjs';
import { model45, model55, syntheticModelResponse, createImageProject, verifyCreativePreserved, exerciseSeedreamLayers, leaveCreative } from './signed-creative-checks.mjs';

assert.equal(process.platform, 'win32');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.GITHUB_REPOSITORY, 'AiW520/tuzi-switch');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
const [baseDir, nextDir, output, installer] = process.argv.slice(2);
assert.ok(['nsis', 'msi'].includes(installer));
const root = path.resolve(output);
fs.mkdirSync(root, { recursive: true });
assert.ok(!fs.existsSync(path.join(process.env.USERPROFILE, '.tuzi-switch')), 'A clean runner profile is required');
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const publicKey = JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json')).plugins.updater.pubkey;
function candidate(dir, role) {
  const c = JSON.parse(fs.readFileSync(path.join(dir, 'candidate.json')));
  verifyCandidateIdentity(c, role);
  assert.equal(c.publicKeySha256, sha(publicKey.trim()));
  for (const [name, hash] of Object.entries(c.files)) {
    assert.equal(path.basename(name), name);
    assert.equal(sha(fs.readFileSync(path.join(dir, name))), hash, `Candidate bytes changed: ${name}`);
  }
  for (const ext of ['exe', 'msi']) {
    const file = path.join(dir, `tuzi-assistant-windows-x64.${ext}`);
    verifySignature(fs.readFileSync(file), fs.readFileSync(`${file}.sig`, 'utf8'), publicKey);
  }
  return c;
}
const BASE_VERSION = pair.base.version;
const TARGET_VERSION = pair.target.version;
const base = candidate(baseDir, 'base');
const next = candidate(nextDir, 'target');
const legacyDir = process.env.LEGACY_INSTALLER_DIR || null;
const legacyVersion = process.env.LEGACY_VERSION || '1.6.0';
const legacySources = {
  '1.6.0': { manifestSha256: 'ab7eb20f36407dfa80631f855cf68633f7876ee5b7b72b930326579c15ec6599', commit: '21cad50c7f5b916b94bccf39c6d594724241bfb1' },
  '1.6.1': { manifestSha256: 'd53747e8c479ebad6cadba2046627f871d59f12c2696521a787f0d723d16a19f', commit: '7c13bc943a4b7116af15593ec0ac18af0ba9727f' },
};
let legacy;
if (legacyDir) {
  assert.ok(Object.hasOwn(legacySources, legacyVersion));
  const manifestBytes = fs.readFileSync(path.join(legacyDir, 'manifest-windows-x64.json'));
  assert.equal(sha(manifestBytes), legacySources[legacyVersion].manifestSha256);
  legacy = JSON.parse(manifestBytes);
  assert.equal(legacy.repository, 'tuziapi/tuzi-switch'); assert.equal(legacy.version, legacyVersion);
  assert.equal(legacy.commit, legacySources[legacyVersion].commit);
  for (const file of legacy.files) {
    assert.equal(path.basename(file.file), file.file);
    assert.equal(sha(fs.readFileSync(path.join(legacyDir, file.file))), file.sha256);
  }
}

const executable = path.join(root, 'installed', 'tu-zi-switch.exe');
const installerTemp = path.join(root, 'installer-temp');
fs.mkdirSync(installerTemp, { recursive: true });
const env = { ...process.env, TUZI_SIGNED_LAB_ROOT: root, TUZI_SIGNED_LAB_EXE: executable };
// No build/repository token is passed to the installed desktop process.
const appEnv = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' };
appEnv.TEMP = installerTemp;
appEnv.TMP = installerTemp;
for (const key of Object.keys(appEnv)) if (/TOKEN|SECRET|PASSWORD|PRIVATE_KEY/i.test(key)) delete appEnv[key];
delete appEnv.CC_SWITCH_TEST_HOME; delete appEnv.TUZI_UPDATER_QA_ROOT;
function powershell(script) {
  const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-OutputFormat', 'Text', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { env, encoding: 'utf8' });
  if (result.status !== 0) throw Error(result.stderr || `PowerShell exited ${result.status}`);
  return result.stdout.trim();
}
const report = {
  kind: 'real-installed-app-subset', platform: 'windows-x64', installerType: installer,
  officialAcceptance: false, discovery: 'synthetic-local-https', signingKey: 'new-official-channel-key',
  fromVersion: BASE_VERSION, toVersion: TARGET_VERSION, base, target: next, checks: {}, requests: [],
  remaining: ['older-official-manual-transition', 'installer-failure', 'full-creative-project-migration', 'business-attribution', 'reviewed-cross-platform-acceptance'],
};
let server, browser;
let mode = 'normal';
let activeVersion = 'not-started', legacyCreative, currentCreative;
report.creativeRequests = [];
const assetName = `tuzi-assistant-windows-x64.${installer === 'msi' ? 'msi' : 'exe'}`;
const release = {
  tag_name: next.tag, html_url: `https://github.com/tuziapi/tuzi-switch/releases/tag/${next.tag}`,
  draft: false, prerelease: false, published_at: '2026-11-15T00:00:00Z', body: 'SYNTHETIC local discovery for real signed candidate verification.',
  assets: Object.entries(next.files).map(([name, digest]) => ({ name, state: 'uploaded', size: fs.statSync(path.join(nextDir, name)).size,
    digest: `sha256:${digest}`, browser_download_url: `https://github.com/tuziapi/tuzi-switch/releases/download/${next.tag}/${name}` })),
};
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function connect(version, timeout = 180000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const endpoint of ['http://127.0.0.1:9222', 'http://localhost:9222', 'http://[::1]:9222']) {
    try {
      const b = await chromium.connectOverCDP(endpoint, { timeout: 3000 });
      report.cdpPages = b.contexts().flatMap(c => c.pages()).map(p => p.url());
      const p = b.contexts().flatMap(c => c.pages()).find(p => /tauri\.localhost|^tauri:/.test(p.url()));
      if (p) {
        const v = await p.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:app|version'));
        if (v === version) { browser = b; p.setDefaultTimeout(30000); return p; }
      }
      await b.close();
    } catch (error) {
      report.connectionErrors ??= {}; report.connectionErrors[endpoint] = String(error);
    }
    }
    await delay(1000);
  }
  throw Error(`No automatically running application at version ${version}`);
}
async function identity(page, version, commit) {
  const value = await page.evaluate(async () => ({
    version: await window.__TAURI_INTERNALS__.invoke('plugin:app|version'),
    identifier: await window.__TAURI_INTERNALS__.invoke('plugin:app|identifier'),
    build: await window.__TAURI_INTERNALS__.invoke('get_update_build_info'),
  }));
  assert.equal(value.version, version); assert.equal(value.identifier, 'com.tuziswitch.desktop');
  assert.equal(value.build.channel, 'stable'); assert.equal(value.build.repository, 'tuziapi/tuzi-switch');
  assert.equal(value.build.commit, commit);
  return value;
}
try {
  powershell(String.raw`
$ErrorActionPreference='Stop'
Import-Module Microsoft.PowerShell.Security
$root=$env:TUZI_SIGNED_LAB_ROOT
$hosts=Join-Path $env:SystemRoot 'System32/drivers/etc/hosts'
Copy-Item $hosts (Join-Path $root 'hosts.original')
[Environment]::GetEnvironmentVariable('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS','User') | Set-Content (Join-Path $root 'webview-env.original')
$cert=New-SelfSignedCertificate -DnsName 'github.com','api.github.com','aiw520.github.io','api.tu-zi.com' -CertStoreLocation Cert:\CurrentUser\My -KeyExportPolicy Exportable -NotAfter (Get-Date).AddDays(1) -FriendlyName 'SYNTHETIC Tuzi updater lab'
$cert.Thumbprint | Set-Content (Join-Path $root 'tls-thumbprint.txt')
$password=ConvertTo-SecureString 'SYNTHETIC-LAB-ONLY' -AsPlainText -Force
Export-PfxCertificate -Cert $cert -FilePath (Join-Path $root 'synthetic-tls.pfx') -Password $password | Out-Null
Export-Certificate -Cert $cert -FilePath (Join-Path $root 'synthetic-tls.cer') | Out-Null
Import-Certificate -FilePath (Join-Path $root 'synthetic-tls.cer') -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
[Environment]::SetEnvironmentVariable('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS','--remote-debugging-port=9222','User')
# Documented WebView2 per-application registry override; temporary runner only.
$policyPath='HKLM:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
$policyNames=@('com.tuziswitch.desktop','tu-zi-switch.exe')
$policyBackup=@()
foreach ($name in $policyNames) {
 $item=Get-ItemProperty -LiteralPath $policyPath -ErrorAction SilentlyContinue
 $property=if ($null -ne $item) { $item.PSObject.Properties[$name] } else { $null }
 $policyBackup += @{name=$name; existed=($null -ne $property); value=$(if ($null -ne $property) { $property.Value } else { $null })}
}
ConvertTo-Json -InputObject $policyBackup | Set-Content (Join-Path $root 'webview-policy.original.json')
New-Item -Path $policyPath -Force | Out-Null
foreach ($name in $policyNames) { New-ItemProperty -LiteralPath $policyPath -Name $name -PropertyType String -Value '--remote-debugging-port=9222' -Force | Out-Null }
Add-Content -Path $hosts -Value @('','127.0.0.1 github.com api.github.com aiw520.github.io api.tu-zi.com')
Clear-DnsClientCache
$webviewGlob=Join-Path ([Environment]::GetEnvironmentVariable('ProgramFiles(x86)')) 'Microsoft/EdgeWebView/Application/*/msedgewebview2.exe'
$programs=@($env:TUZI_SIGNED_LAB_EXE)+@(Get-ChildItem $webviewGlob | ForEach-Object FullName)
if ($programs.Count -lt 2) { throw 'Preinstalled WebView2 runtime required' }
foreach ($program in $programs) {
 New-NetFirewallRule -DisplayName 'SYNTHETIC Tuzi signed updater lab' -Direction Outbound -Action Block -Program $program -RemoteAddress '0.0.0.1-126.255.255.255','128.0.0.0-255.255.255.254','::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff' | Out-Null
 New-NetFirewallRule -DisplayName 'SYNTHETIC Tuzi signed updater lab' -Direction Inbound -Action Block -Program $program -RemoteAddress '0.0.0.1-126.255.255.255','128.0.0.0-255.255.255.254','::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff' | Out-Null
}
`);
  server = https.createServer({ pfx: fs.readFileSync(path.join(root, 'synthetic-tls.pfx')), passphrase: 'SYNTHETIC-LAB-ONLY' }, async (req, res) => {
    const url = new URL(req.url, `https://${req.headers.host}`);
    const requestRecord = { host: url.hostname, path: url.pathname, mode,
      syntheticBalanceKeyPresent: req.url.includes(balanceSyntheticKey) || JSON.stringify(req.headers).includes(balanceSyntheticKey) };
    report.requests.push(requestRecord);
    let requestBody;
    try {
      const chunks = [];
      let length = 0;
      for await (const chunk of req) {
        length += chunk.length;
        assert.ok(length < 1024 * 1024, 'Synthetic request body exceeds fixture limit');
        chunks.push(chunk);
      }
      requestBody = Buffer.concat(chunks).toString();
      requestRecord.syntheticBalanceKeyPresent ||= requestBody.includes(balanceSyntheticKey);
    } catch {
      report.creativeServerErrors ??= [];
      report.creativeServerErrors.push('Synthetic request body could not be inspected');
      res.writeHead(413);res.end();return;
    }
    if (url.pathname.includes(balanceNavigationMarker) ||
      (url.hostname === 'api.tu-zi.com' && url.pathname === '/reseller/' && url.search)) {
      res.setHeader('Content-Type','text/html');res.end(balanceRejectedHtml);return;
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Accept,Content-Type,Cache-Control');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (url.hostname === 'api.tu-zi.com' && url.pathname === '/reseller/' && !url.search) {
      res.setHeader('Content-Type','text/html');res.end(balanceFixtureHtml);return;
    }
    if (url.hostname === 'api.tu-zi.com') {
      try {
        res.setHeader('Content-Type', 'application/json');
        // WebView2 may request the balance page icon without model credentials.
        // Its body has already passed through the credential-leak recorder.
        if (req.method === 'GET' && url.pathname === '/favicon.ico' && !url.search) {
          assert.equal(req.headers.authorization, undefined);
          res.writeHead(204); res.end(); return;
        }
        // The account's public connectivity probe is unrelated to model auth.
        if (req.method === 'GET' && url.pathname === '/api/status') {
          assert.equal(req.headers.authorization, undefined);
          assert.equal(url.searchParams.has('ch'), false);
          res.end(JSON.stringify({ success: true, data: { system_name: 'SYNTHETIC local status' } })); return;
        }
        assert.equal(req.headers.authorization, 'Bearer sk-SYNTHETIC-GENERATION');
        if (req.method === 'GET' && url.pathname === '/v1/models') {
          assert.equal(url.searchParams.has('ch'), false, 'Metadata requests must not be attributed as consumption');
          report.creativeRequests.push({ version: activeVersion, path: url.pathname, syntheticAuthorizationMatched: true });
          res.end(JSON.stringify({ data: [model45, model55].map(id => ({ id, supported_endpoint_types: ['image-generation'], endpoints: { 'image-generation': { path: '/v1/images/generations', method: 'POST' } } })) })); return;
        }
        assert.equal(req.method, 'POST');
        assert.ok(['/v1/images/generations', '/api/v3/images/generations'].includes(url.pathname));
        const body = JSON.parse(requestBody);
        assert.equal(url.pathname, body.model === model55 ? '/api/v3/images/generations' : '/v1/images/generations');
        const response = syntheticModelResponse(body);
        const channels = url.searchParams.getAll('ch');
        // Both signed builds include v3 generation in mediaActions.json.
        if (activeVersion === BASE_VERSION || activeVersion === TARGET_VERSION) assert.deepEqual(channels, ['3']);
        report.creativeRequests.push({ version: activeVersion, path: url.pathname, channels, body, syntheticAuthorizationMatched: true });
        res.end(JSON.stringify(response)); return;
      } catch (error) {
        report.creativeServerErrors ??= []; report.creativeServerErrors.push(String(error));
        res.writeHead(500); res.end(JSON.stringify({ error: 'Synthetic fixture rejected the native request' })); return;
      }
    }
    if (url.hostname === 'api.github.com' && mode === 'central-only') { res.writeHead(403); res.end('SYNTHETIC exhausted API quota'); return; }
    if ((url.hostname === 'api.github.com' && url.pathname === '/repos/tuziapi/tuzi-switch/releases/latest') || (url.hostname === 'aiw520.github.io' && url.pathname === '/tuzi-switch/update-release.json')) {
      res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(release)); return;
    }
    if (url.hostname === 'github.com' && url.pathname === '/tuziapi/tuzi-switch/releases/latest/download/latest.json') {
      res.setHeader('Content-Type', 'application/json'); res.end(fs.readFileSync(path.join(nextDir, 'latest.json'))); return;
    }
    if (url.hostname === 'github.com' && url.pathname === `/tuziapi/tuzi-switch/releases/download/${next.tag}/${assetName}`) {
      if (mode === 'missing') { res.writeHead(404); res.end(); return; }
      const payload = fs.readFileSync(path.join(nextDir, assetName));
      if (mode === 'interrupted') {
        res.writeHead(200, { 'Content-Length': payload.length, Connection: 'close' });
        res.write(payload.subarray(0, 1024), () => res.destroy()); return;
      }
      const bytes = mode === 'corrupt' ? Buffer.concat([payload, Buffer.from('SYNTHETIC TAMPER')]) : payload;
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length }); res.end(bytes); return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(443, '127.0.0.1', resolve); });
  const fixture = { id: 'SYNTHETIC-SIGNED-UPGRADE', name: 'SYNTHETIC signed upgrade preservation', settingsConfig: { env: { ANTHROPIC_AUTH_TOKEN: 'SYNTHETIC-NO-REAL-CREDENTIAL', ANTHROPIC_BASE_URL: 'https://synthetic.invalid' } } };
  function manualInstall(dir) {
    const args = installer === 'msi' ? ['msiexec', '/i', path.resolve(dir, assetName), '/qn', '/norestart', `INSTALLDIR=${path.dirname(executable)}`]
      : [path.resolve(dir, assetName), '/S', `/D=${path.dirname(executable)}`];
    const installed = spawnSync(args[0], args.slice(1), { env: appEnv, encoding: 'utf8', timeout: 180000 });
    assert.equal(installed.status, 0, `Manual installer failed: ${installed.stderr}`);
    assert.ok(fs.existsSync(executable));
  }
  function manualLaunch() {
    const process = spawn(executable, [], { env: appEnv, stdio: 'ignore', detached: true });
    process.unref(); return process;
  }
  async function acknowledgeWelcome(page) {
    const welcome = page.getByRole('button', { name: /^(Got it|我知道了)$/ });
    const visible = await welcome.waitFor({ timeout: 10000 }).then(() => true, () => false);
    if (visible) await welcome.click();
  }
  async function openUpdateDialogFromCanvas(page) {
    const creative = page.getByRole('button', { name: 'opentu 创作', exact: true });
    if (!await page.getByRole('navigation', { name: '创作导航' }).isVisible()) {
      if (!await creative.isVisible())
        await page.getByRole('button', { name: '兔子助手导航', exact: true }).click();
      await creative.click();
    }
    const canvasNotice = page.locator('.canvas-update-notice');
    await canvasNotice.waitFor({ timeout: 90000 });
    const expanded = canvasNotice.getByRole('button', { name: '查看更新', exact: true });
    if (await expanded.count()) {
      await expanded.click();
      return;
    }
    const compact = canvasNotice.locator('.canvas-update-notice__compact');
    await compact.waitFor({ timeout: 30000 });
    await compact.click();
  }
  async function seed(page) {
    await page.evaluate(async provider => {
      await window.__TAURI_INTERNALS__.invoke('add_provider', { app: 'claude', provider, addToLive: false });
      localStorage.setItem('SYNTHETIC-SIGNED-UPGRADE', 'preserve-me');
    }, fixture);
  }
  async function assertPreserved(page) {
    const restored = await page.evaluate(async () => ({
      providers: await window.__TAURI_INTERNALS__.invoke('get_providers', { app: 'claude' }),
      preference: localStorage.getItem('SYNTHETIC-SIGNED-UPGRADE'),
    }));
    assert.deepEqual(restored.providers[fixture.id].settingsConfig, fixture.settingsConfig);
    assert.equal(restored.providers[fixture.id].name, fixture.name);
    assert.equal(restored.preference, 'preserve-me');
  }
  if (legacyDir) {
    manualInstall(legacyDir);
    activeVersion = legacyVersion;
    const old = manualLaunch();
    const oldPage = await connect(legacyVersion, 60000);
    report.legacyIdentity = await identity(oldPage, legacyVersion, legacy.commit);
    await acknowledgeWelcome(oldPage);
    await seed(oldPage);
    await assertPreserved(oldPage);
    legacyCreative = await createImageProject(oldPage, root);
    await leaveCreative(oldPage);
    report.legacyExecutableSha256 = sha(fs.readFileSync(executable));
    await oldPage.screenshot({ path: path.join(root, '00-published-legacy-before-transition.png') });
    // Use the ordinary close behavior with close-to-tray disabled in this synthetic profile.
    await oldPage.evaluate(async () => {
      const settings = await window.__TAURI_INTERNALS__.invoke('get_settings');
      await window.__TAURI_INTERNALS__.invoke('save_settings', { settings: { ...settings, minimizeToTrayOnClose: false } });
    });
    await oldPage.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:window|close', { label: 'main' })).catch(() => {});
    const stopDeadline = Date.now() + 30000;
    while (old.exitCode === null && Date.now() < stopDeadline) await delay(200);
    assert.equal(old.exitCode, 0, 'Published old app must close normally before manual transition');
    report.legacyExitCode = old.exitCode;
    await browser.close(); browser = undefined;
  }
  manualInstall(baseDir);
  activeVersion = BASE_VERSION;
  const beforeHash = sha(fs.readFileSync(executable));
  report.initialExecutableSha256 = beforeHash;
  const initial = manualLaunch();
  report.initialPid = initial.pid;
  initial.on('exit', (code, signal) => { report.initialExit = { code, signal }; });
  let page = await connect(BASE_VERSION, 60000);
  report.baseIdentity = await identity(page, BASE_VERSION, base.commit);
  await acknowledgeWelcome(page);
  if (legacyDir) {
    await assertPreserved(page);
    await verifyCreativePreserved(page, legacyCreative, root, 'manual-transition');
    assert.notEqual(beforeHash, report.legacyExecutableSha256);
    report.manualTransition = { status: 'passed', fromVersion: legacyVersion, toVersion: BASE_VERSION, publishedSource: legacy, sqliteProviderAndWebviewPreference: 'passed' };
    report.checks.manualTransition = 'passed';
    report.remaining = report.remaining.filter(check => check !== 'older-official-manual-transition');
  } else await seed(page);
  // 1.7.3 drops 5.5 tiers. Generate with 4.5 on that build and run
  // 5.5 layer decomposition before restart to verify migrated OCR and pixels.
  currentCreative = await exerciseSeedreamLayers(page, root, BASE_VERSION === '1.7.3' ? '4.5' : '5.5');
  report.checks.baseSeedream55LayersSynthetic = 'passed';
  report.creativeBeforeUpgrade = currentCreative;
  report.checks.completedGenerationPlaceholderRemoved = 'passed';
  if (legacyDir) report.checks.legacyCreativeImageAndTaskPreservation = 'passed';
  await leaveCreative(page);
  await page.reload();
  await openUpdateDialogFromCanvas(page);
  const dialog = page.getByRole('dialog').filter({ hasText: TARGET_VERSION });
  await dialog.waitFor();
  // Match the installed base's localized actions, scoped to this version.
  const downloadOrRetry = dialog.getByRole('button', { name: /^(下载更新|Download update|重新下载|Retry download)$/ });
  const retryDownload = dialog.getByRole('button', { name: /^(重新下载|Retry download)$/ });
  const restartAndUpdate = dialog.getByRole('button', { name: /^(重启并更新|Restart and update)$/ });
  await page.screenshot({ path: path.join(root, '01-real-update-dialog.png') });
  for (const failure of ['corrupt', 'interrupted', 'missing']) {
    mode = failure;
    await downloadOrRetry.click();
    await retryDownload.waitFor({ timeout: 90000 });
    assert.ok(report.requests.some(r => r.path.endsWith(assetName) && r.mode === failure), 'Failure must reach the actual native payload request');
    assert.equal(sha(fs.readFileSync(executable)), beforeHash);
    await identity(page, BASE_VERSION, base.commit);
    assert.equal(await restartAndUpdate.count(), 0);
    report.checks[failure] = 'passed';
    await page.screenshot({ path: path.join(root, `02-${failure}-rejected.png`) });
  }
  mode = 'normal';
  await retryDownload.click();
  await restartAndUpdate.waitFor({ timeout: 120000 });
  await page.screenshot({ path: path.join(root, '03-native-signature-verified.png') });
  // The valid signed payload must also survive a real OS failure while staging
  // its installer. Only the dedicated test temp directory loses create rights.
  // This does not claim coverage of failure inside the external NSIS/MSI process.
  powershell(String.raw`
$ErrorActionPreference='Stop'
$directory=Join-Path $env:TUZI_SIGNED_LAB_ROOT 'installer-temp'
$acl=Get-Acl -LiteralPath $directory
$acl.Sddl | Set-Content (Join-Path $env:TUZI_SIGNED_LAB_ROOT 'installer-temp-acl.original')
$sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User
$rule=[System.Security.AccessControl.FileSystemAccessRule]::new($sid,[System.Security.AccessControl.FileSystemRights]::CreateDirectories,[System.Security.AccessControl.InheritanceFlags]::None,[System.Security.AccessControl.PropagationFlags]::None,[System.Security.AccessControl.AccessControlType]::Deny)
$acl.AddAccessRule($rule)
Set-Acl -LiteralPath $directory -AclObject $acl
$denied=$false
try { [System.IO.Directory]::CreateDirectory((Join-Path $directory 'must-be-denied')) | Out-Null }
catch [System.UnauthorizedAccessException] { $denied=$true }
if (-not $denied) { throw 'Test temp directory did not reject OS directory creation' }
`);
  await restartAndUpdate.click();
  await retryDownload.waitFor({ timeout: 30000 });
  await identity(page, BASE_VERSION, base.commit);
  assert.equal(sha(fs.readFileSync(executable)), beforeHash);
  assert.match(await dialog.innerText(), /安装未完成/);
  await page.screenshot({ path: path.join(root, '03-valid-package-staging-denied.png') });
  report.tempAclRestoration = JSON.parse(powershell(String.raw`
$ErrorActionPreference='Stop'
$directory=Join-Path $env:TUZI_SIGNED_LAB_ROOT 'installer-temp'
$saved=(Get-Content (Join-Path $env:TUZI_SIGNED_LAB_ROOT 'installer-temp-acl.original') -Raw).Trim()
$acl=Get-Acl -LiteralPath $directory
$acl.SetSecurityDescriptorSddlForm($saved)
Set-Acl -LiteralPath $directory -AclObject $acl
$expected=[System.Security.AccessControl.DirectorySecurity]::new()
$expected.SetSecurityDescriptorSddlForm($saved)
$actual=Get-Acl -LiteralPath $directory
function Get-NormalizedRules($security) {
 @($security.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier]) | ForEach-Object {
  '{0}|{1}|{2}|{3}|{4}|{5}' -f $_.IdentityReference.Value,[int]$_.AccessControlType,[int]$_.FileSystemRights,[int]$_.InheritanceFlags,[int]$_.PropagationFlags,$_.IsInherited
 } | Sort-Object) -join ';'
}
$sidType=[System.Security.Principal.SecurityIdentifier]
if ((Get-NormalizedRules $actual) -ne (Get-NormalizedRules $expected) -or
 $actual.AreAccessRulesProtected -ne $expected.AreAccessRulesProtected -or
 $actual.GetOwner($sidType).Value -ne $expected.GetOwner($sidType).Value -or
 $actual.GetGroup($sidType).Value -ne $expected.GetGroup($sidType).Value) {
 throw ('Installer temp ACL restoration differs: expected={0}; actual={1}' -f $saved,$actual.Sddl)
}
$probe=Join-Path $directory 'restored-write-probe'
[System.IO.Directory]::CreateDirectory($probe) | Out-Null
[System.IO.Directory]::Delete($probe)
@{ originalSddl=$saved; restoredSddl=$actual.Sddl; ownerGroupAndRulesMatch=$true; writeProbePassed=$true } | ConvertTo-Json -Compress
`));
  report.checks.validSignedPackageStagingPermissionDenied = 'passed';
  report.installerFailureScope = 'OS denies temporary installer directory creation after signature verification; application remains alive. External installer failure remains unverified.';
  await retryDownload.click();
  await restartAndUpdate.waitFor({ timeout: 120000 });
  mode = 'central-only';
  await restartAndUpdate.click();
  activeVersion = TARGET_VERSION;
  // No manual launch here: the native updater/installer must restart the app.
  page = await connect(TARGET_VERSION);
  report.targetIdentity = await identity(page, TARGET_VERSION, next.commit);
  const preserved = await page.evaluate(async () => ({
    providers: await window.__TAURI_INTERNALS__.invoke('get_providers', { app: 'claude' }),
    preference: localStorage.getItem('SYNTHETIC-SIGNED-UPGRADE'),
  }));
  assert.deepEqual(preserved.providers[fixture.id].settingsConfig, fixture.settingsConfig);
  assert.equal(preserved.providers[fixture.id].name, fixture.name);
  assert.equal(preserved.preference, 'preserve-me');
  report.finalExecutableSha256 = sha(fs.readFileSync(executable));
  assert.notEqual(report.finalExecutableSha256, beforeHash);
  assert.ok(report.requests.some(r => r.path.endsWith(assetName) && r.mode === 'normal'));
  Object.assign(report.checks, { download: 'passed', nativeSignature: 'passed', install: 'passed', automaticRestart: 'passed', version: 'passed', sqliteProviderAndWebviewPreference: 'passed', sameInstallationRetry: 'passed' });
  await page.screenshot({ path: path.join(root, '04-real-restarted-application.png') });
  await verifyCreativePreserved(page, currentCreative, root, 'signed-upgrade');
  report.checks.creativeImageLayerOcrTaskPreservation = 'passed';
  assert.equal(report.creativeRequests.filter(r => r.version === BASE_VERSION && r.body && !r.body.layer_decomposition_options).length, 1);
  assert.equal(report.creativeRequests.filter(r => r.version === BASE_VERSION && r.path === '/api/v3/images/generations' && r.body.layer_decomposition_options).length, 1);
  const targetEvidence = path.join(root, 'target-native');
  fs.mkdirSync(targetEvidence, { recursive: true });
  report.creativeAfterUpgrade = await createImageProject(page, targetEvidence, '5.5');
  const generated = report.creativeRequests.filter(r => r.version === TARGET_VERSION && r.path === '/api/v3/images/generations' && !r.body.layer_decomposition_options);
  assert.equal(generated.length, 1);
  assert.equal(generated[0].body.model, model55);
  assert.equal(generated[0].body.size, '2048x2048');
  report.checks.nativeSeedream55Synthetic = 'passed';
  assert.deepEqual(generated[0].channels, ['3']);
  report.checks.targetNativeBusinessAttribution = 'passed';
  assert.ok(!report.creativeServerErrors?.length, 'All native synthetic provider requests must match the contract');
  report.checks.installedDesktopAttributionSynthetic = 'passed';
  report.creativeScope = 'Actual installed UI/native HTTP and persistence; synthetic provider only. No production consumption records, real model quality or complete project-format migration acceptance.';
  report.proxySecurity = await verifyInstalledProxy(page);
  report.checks.installedProxyCredentialsAndRecovery = 'passed';
  report.balanceWebview = await verifyBalanceWebview(page,browser,report);
  report.checks.nativeBalanceWebviewBoundaries = 'passed';
  await leaveCreative(page);
  await page.getByRole('button', {name: /^(Settings|设置)$/}).first().click();
  await page.getByRole('tab', {name: /^(About & updates|关于与更新)$/}).click();
  await page.getByRole('button', {name: /^(Check for Updates|检查更新)$/}).click();
  await page.locator('[data-sonner-toast] [data-title]').filter({hasText: /^(Up to Date|已是最新)$/}).waitFor({timeout:90000});
  await page.screenshot({path:path.join(root,'10-central-feed-up-to-date-api-blocked.png')});
  for (let attempt=0; attempt<45 && !report.requests.some(r => r.host==='aiw520.github.io' && r.mode==='central-only'); attempt++) await new Promise(resolve=>setTimeout(resolve,1000));
  assert.ok(report.requests.some(r => r.host==='aiw520.github.io' && r.mode==='central-only'), 'Target must read central update feed');
  assert.ok(report.requests.some(r => r.path.endsWith('/latest.json') && r.mode==='central-only'), 'Target must validate native manifest');
  assert.ok(!report.requests.some(r => r.host==='api.github.com' && r.path==='/repos/tuziapi/tuzi-switch/releases/latest' && r.mode==='central-only'), 'Target must not consume GitHub API quota');
  report.checks.centralFeedAfterUpgradeWithApiBlocked='passed';
  report.subsetStatus = 'passed';
} catch (error) {
  report.subsetStatus = 'failed'; report.error = String(error);
  try {
    report.processDiagnostics = JSON.parse(powershell(String.raw`
@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $env:TUZI_SIGNED_LAB_EXE -or $_.Name -eq 'msedgewebview2.exe' } | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,@{Name='debugArguments';Expression={@([regex]::Matches($_.CommandLine,'--remote-debugging[^ ]*') | ForEach-Object Value)}}) | ConvertTo-Json -Compress
`));
  } catch (diagnosticError) { report.diagnosticError = String(diagnosticError); }
  try {
    report.debugListeners = JSON.parse(powershell(String.raw`
@(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq 9222 } | Select-Object LocalAddress,LocalPort,OwningProcess) | ConvertTo-Json -Compress
`) || '[]');
  } catch {}
  report.launchDebugArguments = appEnv.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS;
  const log = path.join(process.env.USERPROFILE, '.tuzi-switch', 'logs', 'tuzi-switch.log');
  if (fs.existsSync(log)) report.startupLogTail = fs.readFileSync(log, 'utf8').split(/\r?\n/).slice(-80);

  try {
    const failurePage = browser?.contexts()[0]?.pages()[0];
    await failurePage?.screenshot({ path: path.join(root, 'failure.png') });
    report.failureUi = (await failurePage?.locator('body').innerText())?.slice(0, 20000);
  } catch {}
  throw error;
} finally {
  try {
    powershell(String.raw`
$ErrorActionPreference='Stop'
Import-Module Microsoft.PowerShell.Security
$root=$env:TUZI_SIGNED_LAB_ROOT
$cleanupErrors=@()
$operations=@({
Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $env:TUZI_SIGNED_LAB_EXE } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}, {
$saved=Join-Path $root 'installer-temp-acl.original'
if (Test-Path $saved) {
 $directory=Join-Path $root 'installer-temp'
 $acl=Get-Acl -LiteralPath $directory
 $acl.SetSecurityDescriptorSddlForm((Get-Content $saved -Raw).Trim())
 Set-Acl -LiteralPath $directory -AclObject $acl
}
}, {
if (Test-Path (Join-Path $root 'hosts.original')) { Copy-Item (Join-Path $root 'hosts.original') (Join-Path $env:SystemRoot 'System32/drivers/etc/hosts') -Force; Clear-DnsClientCache }
}, {
if (Test-Path (Join-Path $root 'webview-env.original')) {
 $previous=[System.IO.File]::ReadAllText((Join-Path $root 'webview-env.original')).Trim()
 if ($previous.Length -eq 0) { $previous=$null }
 [Environment]::SetEnvironmentVariable('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS',$previous,'User')
}
}, {
if (Test-Path (Join-Path $root 'webview-policy.original.json')) {
 $policyPath='HKLM:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
 $original=Get-Content (Join-Path $root 'webview-policy.original.json') -Raw | ConvertFrom-Json
 foreach ($property in $original) {
  if ($property.existed) { New-ItemProperty -LiteralPath $policyPath -Name $property.name -PropertyType String -Value $property.value -Force | Out-Null }
  else { Remove-ItemProperty -LiteralPath $policyPath -Name $property.name -ErrorAction SilentlyContinue }
 }
}
}, {
Get-NetFirewallRule -DisplayName 'SYNTHETIC Tuzi signed updater lab' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
}, {
if (Test-Path (Join-Path $root 'tls-thumbprint.txt')) {
 $thumb=(Get-Content (Join-Path $root 'tls-thumbprint.txt') -Raw).Trim()
 Remove-Item "Cert:\CurrentUser\My\$thumb","Cert:\LocalMachine\Root\$thumb" -Force -ErrorAction SilentlyContinue
}
})
foreach ($operation in $operations) {
 try { & $operation } catch { $cleanupErrors += $_.Exception.Message }
}
if ($cleanupErrors.Count) { throw ($cleanupErrors -join '; ') }
`);
  } catch (error) {
    report.cleanupError = String(error);
    report.subsetStatus = 'failed';
    process.exitCode = 1;
  } finally {
    try { await browser?.close(); } catch {}
    server?.closeAllConnections(); server?.close();
    fs.writeFileSync(path.join(root, 'results.json'), JSON.stringify(report, null, 2));
  }
}

