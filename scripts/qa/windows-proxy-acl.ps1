param([switch]$Worker, [string]$Lab, [switch]$ExpectStandard, [string]$NativeProbe)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

if ($Worker) {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $elevated = ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if ($ExpectStandard -and $elevated) { throw 'Expected a non-administrator test token' }
    $encoded = [IO.File]::ReadAllText((Join-Path $Lab 'production-script.base64'))
    $cases = @()
    foreach ($kind in @('directory', 'file')) {
        foreach ($name in @('repeat', ([string][char]0x5154 + [char]0x5B50 + ' space & quote'' dollar$'))) {
            $path = Join-Path $Lab ($kind + '-' + $name)
            if ($kind -eq 'directory') { [IO.Directory]::CreateDirectory($path) | Out-Null }
            else { [IO.File]::WriteAllBytes($path, [byte[]]@()) }
            foreach ($iteration in 1..4) {
                $info = [Diagnostics.ProcessStartInfo]::new()
                $info.FileName = Join-Path $PSHOME 'powershell.exe'
                if ($NativeProbe) {
                    $info.FileName = $NativeProbe
                    $info.Arguments = '"' + $path + '" ' + $kind
                } else { $info.Arguments = '-NoProfile -NonInteractive -EncodedCommand ' + $encoded }
                $info.UseShellExecute = $false
                $info.CreateNoWindow = $true
                $info.RedirectStandardOutput = $true
                $info.RedirectStandardError = $true
                $info.EnvironmentVariables['TUZI_PROXY_PRIVATE_PATH'] = $path
                $info.EnvironmentVariables['TUZI_PROXY_DIRECTORY'] = $(if ($kind -eq 'directory') { '1' } else { '0' })
                $process = [Diagnostics.Process]::new()
                $process.StartInfo = $info
                $process.Start() | Out-Null
                $stdout = $process.StandardOutput.ReadToEndAsync()
                $stderr = $process.StandardError.ReadToEndAsync()
                $timedOut = -not $process.WaitForExit(60000)
                if ($timedOut) { $process.Kill(); $process.WaitForExit() }
                $entry = @{ kind=$kind; case=$name; iteration=$iteration; exitCode=$process.ExitCode; timedOut=$timedOut; stdout=$stdout.Result; stderr=$stderr.Result; aclVerified=$false }
                try {
                    $sections = [Security.AccessControl.AccessControlSections]::Owner -bor [Security.AccessControl.AccessControlSections]::Access
                    $acl = if ($kind -eq 'directory') { [IO.Directory]::GetAccessControl($path, $sections) } else { [IO.File]::GetAccessControl($path, $sections) }
                    $owner = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
                    $rules = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
                    $expectedInheritance = if ($kind -eq 'directory') { [Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit } else { [Security.AccessControl.InheritanceFlags]::None }
                    $entry.aclVerified = $acl.AreAccessRulesProtected -and $owner -eq $identity.User.Value -and $rules.Count -eq 1
                    foreach ($rule in $rules) {
                        if ($rule.IdentityReference.Value -ne $identity.User.Value -or $rule.AccessControlType -ne 'Allow' -or $rule.IsInherited -or $rule.FileSystemRights -ne [Security.AccessControl.FileSystemRights]::FullControl -or $rule.InheritanceFlags -ne $expectedInheritance -or $rule.PropagationFlags -ne [Security.AccessControl.PropagationFlags]::None) { $entry.aclVerified = $false }
                    }
                    $entry.ownerIsCaller = $owner -eq $identity.User.Value
                    $entry.protected = $acl.AreAccessRulesProtected
                    $entry.ruleCount = $rules.Count
                    if ($kind -eq 'file' -and $process.ExitCode -eq 0 -and $entry.aclVerified) {
                        [IO.File]::WriteAllText($path, 'SYNTHETIC PROXY ACL PROBE')
                        $entry.fileStillWritable = [IO.File]::ReadAllText($path) -eq 'SYNTHETIC PROXY ACL PROBE'
                    }
                } catch { $entry.verificationError = $_.Exception.GetBaseException().Message }
                $cases += $entry
                $process.Dispose()
            }
        }
    }
    $failed = @($cases | Where-Object { $_.exitCode -ne 0 -or $_.timedOut -or -not $_.aclVerified }).Count
    @{ source='src-tauri/src/proxy/client_auth.rs::restrict_access'; elevated=$elevated; powershell=$PSVersionTable.PSVersion.ToString(); failed=$failed; cases=$cases } | ConvertTo-Json -Depth 8 | Set-Content -Encoding UTF8 (Join-Path $Lab 'result.json')
    exit $(if ($failed) { 1 } else { 0 })
}

# Run only on a disposable hosted runner. Never touch a user application profile.
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Disposable GitHub-hosted runner required' }
$source = [IO.File]::ReadAllText((Join-Path $pwd 'src-tauri/src/proxy/private_access_windows.ps1'))
$encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($source))
$root = Join-Path $env:RUNNER_TEMP ('tuzi-proxy-acl-' + [guid]::NewGuid().ToString('N'))
$account = 'TuziProxyAclProbe'
$password = ConvertTo-SecureString ('aA1!' + [guid]::NewGuid().ToString('N')) -AsPlainText -Force
New-Item -ItemType Directory -Path $root | Out-Null
New-Item -ItemType Directory -Force -Path 'proxy-acl-results' | Out-Null
$failed = $false
try {
    New-LocalUser -Name $account -Password $password -AccountNeverExpires | Out-Null
    Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $account
    $sid = (Get-LocalUser $account).SID.Value
    & icacls.exe $root /grant "*${sid}:(OI)(CI)M" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Cannot grant synthetic lab access' }
    foreach ($mode in @('elevated', 'standard')) {
        $labPath = Join-Path $root $mode
        New-Item -ItemType Directory -Path $labPath | Out-Null
        [IO.File]::WriteAllText((Join-Path $labPath 'production-script.base64'), $encoded)
        Copy-Item $PSCommandPath (Join-Path $labPath 'worker.ps1')
        if ($NativeProbe) { Copy-Item $NativeProbe (Join-Path $labPath 'probe.exe') }
        $arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + (Join-Path $labPath 'worker.ps1') + '" -Worker -Lab "' + $labPath + '"'
        if ($NativeProbe) { $arguments += ' -NativeProbe "' + (Join-Path $labPath 'probe.exe') + '"' }
        $parameters = @{ FilePath=(Join-Path $PSHOME 'powershell.exe'); ArgumentList=$arguments; PassThru=$true; RedirectStandardOutput=(Join-Path $labPath 'worker.stdout'); RedirectStandardError=(Join-Path $labPath 'worker.stderr') }
        if ($mode -eq 'standard') {
            $parameters.Credential = [Management.Automation.PSCredential]::new("$env:COMPUTERNAME\$account", $password)
            $parameters.LoadUserProfile = $true
            $parameters.ArgumentList += ' -ExpectStandard'
        }
        $process = Start-Process @parameters
        $process.Handle | Out-Null
        if (-not $process.WaitForExit(300000)) { $process.Kill(); throw 'ACL test worker timed out' }
        $resultPath = Join-Path $labPath 'result.json'
        if (Test-Path $resultPath) { Copy-Item $resultPath "proxy-acl-results/$mode.json"; Get-Content $resultPath }
        else { $failed = $true; Get-Content (Join-Path $labPath 'worker.stderr') }
        if ($process.ExitCode -ne 0) { $failed = $true }
    }
} finally {
    Remove-LocalUser -Name $account -ErrorAction SilentlyContinue
    # Private files intentionally remain private on the disposable runner.
}
if ($failed) { exit 1 }
