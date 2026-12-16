#requires -Version 7
[CmdletBinding()]
param(
 [Parameter(Mandatory)][string]$Extension,
 [string]$DshHome = $(if($env:DSH_HOME){$env:DSH_HOME}else{Join-Path $HOME '.dsh'}),
 [ValidateRange(1024,65535)][int]$Port=52819,
 [switch]$Apply
)
$ErrorActionPreference='Stop'
if(!$IsWindows){throw 'Windows PowerShell 7 and NTFS required.'}
function LocalDir([string]$dir){
 $obj=Get-Item -LiteralPath $dir -Force
 if(!$obj.PSIsContainer -or $obj.FullName -notmatch '^[a-zA-Z]:\\'){throw 'Use a local directory.'}
 $result=$obj.FullName
 while($obj){
   if($obj.LinkType -or (Test-Path -LiteralPath (Join-Path $obj.FullName '.git'))){throw 'Use an installed copy outside a repository, without symlinks or junctions.'}
   $obj=$obj.Parent
 }
 return $result
}
$ext=LocalDir $Extension
$root=LocalDir $DshHome
if($root -eq $ext){throw 'Select distinct directories.'}
$manifest=Get-Content -LiteralPath "$ext\manifest.json" -Raw |ConvertFrom-Json
if($manifest.version_name -ne '0.4.2-dsh.13' -or $manifest.background.service_worker -ne 'background.js' -or $manifest.web_accessible_resources -or !(Test-Path -LiteralPath "$ext\dsh-edge-transport.js" -PathType Leaf)){throw 'Select the extracted .13 extension folder containing manifest.json.'}
$name='dsh-edge-pair-v1.json'
$files=@("$root\$name","$ext\$name")
foreach($path in $files){if(Test-Path -LiteralPath $path){throw 'Existing pairing found. No file overwritten. Keep the existing pair or move both files to a private backup before re-pairing.'}}
if(!$Apply){"Checked paths. Re-run with -Apply to create one user-only pair for 127.0.0.1:$Port.";return}
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
$made=[Collections.Generic.List[string]]::new()
try{
 $payload=[Text.Encoding]::UTF8.GetBytes((@{secret=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant();port=$Port}|ConvertTo-Json -Compress))
 foreach($path in $files){
  $security=[Security.AccessControl.FileSecurity]::new()
  $security.SetAccessRuleProtection($true,$false)
  $security.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','Allow'))
  $stream=[IO.FileSystemAclExtensions]::Create([IO.FileInfo]::new($path),[IO.FileMode]::CreateNew,[Security.AccessControl.FileSystemRights]::FullControl,[IO.FileShare]::None,4096,[IO.FileOptions]::None,$security)
  $made.Add($path)
  try{$stream.Write($payload,0,$payload.Length)}finally{$stream.Dispose()}
  $acl=Get-Acl -LiteralPath $path
  if(!$acl.AreAccessRulesProtected -or @($acl.Access).Count -ne 1 -or $acl.Access[0].IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -ne $sid.Value){throw 'The directory does not support private ACLs.'}
 }
 if((Get-FileHash -LiteralPath $files[0]).Hash -ne (Get-FileHash -LiteralPath $files[1]).Hash){throw 'Pair mismatch'}
 "Created private pair for 127.0.0.1:$Port. Restart DSH and reload the unpacked extension. Do not share either file."
}catch{
 foreach($path in $made){
  if($path -in $files -and (Test-Path -LiteralPath $path) -and !(Get-Item -LiteralPath $path).LinkType){Remove-Item -LiteralPath $path}
 }
 throw
}finally{if($payload){[Array]::Clear($payload)}}
