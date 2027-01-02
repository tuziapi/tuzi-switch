"""Independent Mac artifact review; partial reports never pass the four-path gate."""
import json,hashlib,tarfile,zipfile,subprocess,plistlib
from pathlib import Path
from resolve_artifact_job import resolve_job,macos_job_name
repo=Path('/Users/sdy09/Documents/tuzi-switch');root=Path('/tmp/tuzi-177-upgrades');review=Path('/tmp/tuzi-177-evidence-independent');products=Path('/tmp/tuzi-177-candidate-53262352066')
load=lambda p:json.loads(p.read_text())
def sha_stream(f):
 h=hashlib.sha256()
 while True:
  b=f.read(1024*1024)
  if not b:break
  h.update(b)
 return h.hexdigest()
def digest(p):
 with p.open('rb') as f:return sha_stream(f)
run=load(root/'macos-run.json');jobs=load(root/'macos-jobs.json')['jobs'];artifacts=load(root/'macos-artifacts.json')['artifacts'];candidate=load(products/'candidate.json')
approved=load(root/'approved-runs.json')['macos']
assert str(run['id'])==approved['runId'] and run['head_sha']==approved['harnessCommit']
assert run['repository']['full_name']=='AiW520/tuzi-switch' and run['event']=='workflow_dispatch' and run['path']=='.github/workflows/unified-release.yml'
for filename in ['scripts/signed-macos-upgrade.py','scripts/signed_candidate_identity.py']:
 assert subprocess.check_output(['git','show',run['head_sha']+':'+filename],cwd=repo)==(repo/filename).read_bytes(),filename
workflow_source=subprocess.check_output(['git','show',run['head_sha']+':.github/workflows/signed-candidate-macos.yml'],cwd=repo,text=True)
expected={}
for platform in ['macos-arm64','macos-x64']:
 archive=products/f'tuzi-assistant-{platform}.app.tar.gz';assert digest(archive)==candidate['files'][archive.name]
 with tarfile.open(archive,'r:gz') as t:
  expected[platform]={str(Path(m.name).relative_to(Path(m.name).parts[0])):sha_stream(t.extractfile(m)) for m in t.getmembers() if m.isfile()}
  info=next(m for m in t.getmembers() if m.name.endswith('/Contents/Info.plist'))
  plist=plistlib.load(t.extractfile(info));assert plist['CFBundleShortVersionString']=='1.7.7' and plist['CFBundleIdentifier']=='com.tuziswitch.desktop'
required=['publishedLegacyManualTransition','legacyCreativeImageProjectPreservation','corrupt','interrupted','missing','validSignedPackageStagingPermissionDenied','nativeTitlebarClearance','creativeImageProjectPreservation','nativeBusinessAttribution','download','nativeSignature','install','automaticRestart','exactSignedTargetBytes','welcomePreferencePreserved','sameInstallationRetry','centralFeedAfterUpgradeWithApiBlocked']
records=[]
for artifact in artifacts:
 name=artifact['name']
 if not name.startswith('signed-installed-macos-'):continue
 folder=root/'macos'/name
 if not folder.is_dir():continue
 platform=name.split('signed-installed-macos-')[1].split('-from-')[0];legacy=name.split('-from-')[1]
 a=load(folder/'results.json')
 jobname=macos_job_name(workflow_source,platform,legacy,a['runner']['label'])
 job,inherited=resolve_job(artifact,jobs,jobname)
 attempt=run if job['run_attempt']==run['run_attempt'] else load(root/f'macos-attempt-{job["run_attempt"]}.json')
 assert attempt['id']==run['id'] and attempt['head_sha']==run['head_sha'] and attempt['run_attempt']==job['run_attempt'] and attempt['status']=='completed'
 assert artifact['workflow_run']['id']==run['id'] and artifact['workflow_run']['head_sha']==run['head_sha'] and not artifact['expired']
 archive=root/'macos'/(name+'.zip');assert 'sha256:'+digest(archive)==artifact['digest']
 with zipfile.ZipFile(archive) as z:
  assert len(z.namelist())==len(set(z.namelist()))
  for m in z.infolist():
   if m.is_dir():continue
   assert '..' not in Path(m.filename).parts and not m.filename.startswith('/')
   with z.open(m) as f:assert sha_stream(f)==digest(folder/m.filename),(name,m.filename)
 a=load(folder/'results.json');assert a['kind']=='real-installed-macos-subset' and a['platform']==platform and a['subsetStatus']=='passed'
 assert a['target']==candidate and a['base']['runId']=='52314778564' and a['base']['commit']=='20386357dbcda09f8cc17a1437fafd1808b7cefb'
 for key in ['error','cleanupError','cleanupErrors','creativeServerErrors']:assert not a.get(key),(name,key)
 for key in required:assert a['checks'].get(key)=='passed',(name,key)
 assert a['installedTarget']['files']==expected[platform]
 assert a['installedTarget']['version']=='1.7.7' and a['installedTarget']['identifier']=='com.tuziswitch.desktop'
 assert a['installedBase']['version']=='1.7.6' and a['installedBase']['identifier']=='com.tuziswitch.desktop'
 manual=a['manualTransition'];assert manual['fromVersion']==legacy and manual['toVersion']=='1.7.6' and manual['status']=='passed' and manual['oldExitCode']==0
 assert manual['source']['version']==legacy and manual['source']['applicationId']=='com.tuziswitch.desktop' and manual['source']['repository']=='tuziapi/tuzi-switch'
 assert a['legacyCreativeRecord']['bytes']>0 and len(a['legacyCreativeRecord']['value'])==64
 assert a['oldExitCode']==0 and a['initialPid']!=a['restartedPid']
 assert a['architecture']==a['runner']['architecture']==('x86_64' if platform=='macos-x64' else 'arm64')
 assert [b['version'] for b in a['nativeBusinessRequests']]==['1.7.6','1.7.7']
 assert all(b['syntheticAuthorizationMatched'] is True and b['channels']==['3'] for b in a['nativeBusinessRequests'])
 for key in ['testCaTrustedBeforeRevocation','unrelatedAdminTrustPreserved','testCaRejectedAfterRevocation','testCaDenyRecordRetainedUntilRunnerDisposal']:assert a[key] is True
 g=a['nativeTitlebarGeometry'];assert g['actualGap']>=g['requiredGap']==12
 assert g['actualGap']==g['navigation'][0]-max(c['bounds'][0]+c['bounds'][2] for c in g['nativeControls'])
 requests=a['requests'];asset=f'/tuziapi/tuzi-switch/releases/download/v1.7.7/tuzi-assistant-{platform}.app.tar.gz'
 for mode in ['corrupt','interrupted','missing','normal']:assert any(r['host']=='github.com' and r['path']==asset and r['mode']==mode for r in requests)
 central=[r for r in requests if r['mode']=='central-only']
 assert any(r['host']=='aiw520.github.io' and r['path']=='/tuzi-switch/update-release.json' for r in central)
 assert any(r['host']=='github.com' and r['path']=='/tuziapi/tuzi-switch/releases/latest/download/latest.json' for r in central)
 assert not any(r['host']=='api.github.com' and r['path']=='/repos/tuziapi/tuzi-switch/releases/latest' for r in central)
 records.append({'artifact':name,'artifactId':str(artifact['id']),'artifactDigest':artifact['digest'],'jobId':str(job['id']),'runAttempt':job['run_attempt'],'runAttemptConclusion':attempt['conclusion'],'copiedSuccessJobIds':inherited,'rawResultSha256':digest(folder/'results.json'),'centralScreenshotSha256':digest(folder/'10-central-feed-up-to-date-api-blocked.png'),'exactInstalledCandidateFiles':len(expected[platform]),'installedExecutableSha256':expected[platform]['Contents/MacOS/tu-zi-switch'],'nativeTitlebarGap':g['actualGap']})
complete=len(records)==4
if complete:
 assert run['status']=='completed' and run['conclusion']=='success'
 assert {r['artifact'] for r in records}=={f'signed-installed-macos-macos-{arch}-from-{legacy}' for arch in ['arm64','x64'] for legacy in ['1.6.0','1.6.1']}
result={'status':'passed' if complete else 'partial-reviewed','scope':'four Mac real installed upgrades' if complete else 'three downloaded Mac paths; fourth required before gate completion','candidateCommit':candidate['commit'],'candidateRunId':candidate['runId'],'runId':str(run['id']),'harnessCommit':run['head_sha'],'reviewedPaths':len(records),'requiredPaths':4,'records':records,'reviewedAssertions':['All ZIP members match extracted files and artifact digests','Installed app complete file maps independently match fixed signed candidate archives','Legacy image record and welcome preference persist through manual and signed upgrades','Damaged/interrupted/missing payload rejected; actual staging permission denial, retry and native restart','Native synthetic request attributed to ch=3; titlebar controls clear navigation','Ephemeral CA trusted positive control, revoked negative control and unrelated trust preservation','Central feed used after native restart without official releases/latest API'],'limitations':['Synthetic providers only; no real model quality or production billing claim','Installer failure covers staging, not privileged final replacement','Original reports preserve officialAcceptance=false and business-provider-acceptance remaining item','Original attempt1 workflow failed; three successful executed jobs are attributed to attempt1, copied success IDs retained as metadata']}
(review/('macos-review.json' if complete else 'macos-partial-review.json')).write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps({'status':result['status'],'paths':len(records),'records':records},indent=2))
