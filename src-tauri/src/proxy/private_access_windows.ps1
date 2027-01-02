$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
    $path = $env:TUZI_PROXY_PRIVATE_PATH
    $directory = $env:TUZI_PROXY_DIRECTORY -eq '1'
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $attributes = [IO.File]::GetAttributes($path)
    if (($attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Reparse point refused' }
    if ((($attributes -band [IO.FileAttributes]::Directory) -ne 0) -ne $directory) { throw 'Path type mismatch' }
    $ownerSection = [Security.AccessControl.AccessControlSections]::Owner
    if ($directory) {
        $acl = [Security.AccessControl.DirectorySecurity]::new()
        $owner = [IO.Directory]::GetAccessControl($path, $ownerSection).GetOwner([Security.Principal.SecurityIdentifier])
        $inheritance = [Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit
    } else {
        $acl = [Security.AccessControl.FileSecurity]::new()
        $owner = [IO.File]::GetAccessControl($path, $ownerSection).GetOwner([Security.Principal.SecurityIdentifier])
        $inheritance = [Security.AccessControl.InheritanceFlags]::None
    }
    # Persist only modified owner/DACL sections. Set-Acl would also request SACL
    # privileges on repeated calls by a standard user.
    if ($owner.Value -ne $sid.Value) { $acl.SetOwner($sid) }
    $acl.SetAccessRuleProtection($true, $false)
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', $inheritance, 'None', 'Allow'))
    if ($directory) { [IO.Directory]::SetAccessControl($path, $acl) }
    else { [IO.File]::SetAccessControl($path, $acl) }
    $sections = $ownerSection -bor [Security.AccessControl.AccessControlSections]::Access
    $actual = if ($directory) { [IO.Directory]::GetAccessControl($path, $sections) } else { [IO.File]::GetAccessControl($path, $sections) }
    if (-not $actual.AreAccessRulesProtected -or $actual.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $sid.Value) { throw 'Owner or inheritance verification failed' }
    $rules = @($actual.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
    if ($rules.Count -ne 1) { throw 'Unexpected access rule count' }
    $rule = $rules[0]
    if ($rule.IdentityReference.Value -ne $sid.Value -or $rule.AccessControlType -ne 'Allow' -or $rule.IsInherited -or
        $rule.FileSystemRights -ne [Security.AccessControl.FileSystemRights]::FullControl -or
        $rule.InheritanceFlags -ne $inheritance -or $rule.PropagationFlags -ne [Security.AccessControl.PropagationFlags]::None) { throw 'Unexpected access rule' }
    exit 0
} catch {
    # No paths, account names or arbitrary OS diagnostics leave this process.
    exit 1
}
