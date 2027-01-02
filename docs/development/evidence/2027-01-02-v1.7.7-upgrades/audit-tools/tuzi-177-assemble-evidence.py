"""Assemble reviewed evidence only after all 14 immutable installed reports pass."""
import json, hashlib, shutil, re, zipfile
from pathlib import Path
from datetime import datetime, timezone
repo=Path('/Users/sdy09/Documents/tuzi-switch')
root=Path('/tmp/tuzi-177-upgrades')
output=repo/'docs/development/evidence/2027-01-02-v1.7.7-upgrades'
candidate=json.loads(Path('/tmp/tuzi-177-candidate-53262352066/candidate.json').read_text())
assert candidate['commit']=='8fa43a1ec6d9df5108f2973acc12768ca18abc62'
assert candidate['runId']=='53262352066'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
required=['download','signature','install','restart','version','dataPreservation','corruptPackage','networkFailure','installFailure','retry','businessAttribution','centralFeedAfterUpgradeWithApiBlocked']
platforms={'macos-arm64':['app'],'macos-x64':['app'],'windows-x64':['nsis','msi'],'linux-x64':['appimage','deb','rpm']}
records=[]
approved=json.loads((root/'approved-runs.json').read_text())
import runpy, subprocess
mac_module=runpy.run_path('/tmp/tuzi-177-macos-audit.py')
# A cached completed attempt must never hide a newly queued/running rerun.
for runid,commit in mac_module['EXPECTED'].items():
 live=json.loads(subprocess.check_output(['gh','api',f'repos/AiW520/tuzi-switch/actions/runs/{runid}'],timeout=60))
 saved=json.loads((Path('/tmp/tuzi-177-upgrades/macos-runs')/runid/'macos-run.json').read_text())
 assert live['status']=='completed' and live['head_sha']==commit
 assert all(live[key]==saved[key] for key in ['id','run_attempt','head_sha','status','conclusion','updated_at']), 'Refresh all terminal metadata before assembling'
mac_audit=mac_module['validate']()
selection=json.loads(Path('/tmp/tuzi-177-macos-selection.json').read_text())
assert selection['status']=='reviewed-complete'
sources=[{'family':f,'root':str(root),**approved[f]} for f in ['windows','linux']]+[{'family':'macos',**x} for x in selection['sources']]
for source in sources:
 family=source['family'];data_root=Path(source['root'])
 run=json.loads((data_root/f'{family}-run.json').read_text())
 artifacts=json.loads((data_root/f'{family}-artifacts.json').read_text())['artifacts']
 jobs=json.loads((data_root/f'{family}-jobs.json').read_text())['jobs']
 assert str(run['id'])==source['runId'] and run['head_sha']==source['harnessCommit']
 assert run['path']=='.github/workflows/unified-release.yml' and run['event']=='workflow_dispatch'
 assert run['status']=='completed'
 if family!='macos':assert run['conclusion']=='success',family
 else:
  assert data_root.resolve()==(Path('/tmp/tuzi-177-upgrades/macos-runs')/source['runId']).resolve()
  assert any(x['runId']==str(run['id']) and x['harnessCommit']==run['head_sha'] and x['runConclusion']==run['conclusion'] for x in mac_audit)
 assert run['repository']['full_name']=='AiW520/tuzi-switch'
 for artifact in artifacts:
  name=artifact['name']
  if family=='macos' and name not in source['selected']:continue
  if not name.startswith(f'signed-installed-{family}-') or '-driver-probe-' in name:continue
  if family=='macos':
   m=re.fullmatch(r'signed-installed-macos-(macos-(?:arm64|x64))-from-(1\.6\.[01])',name); assert m,name
   platform,legacy=m.groups(); installer='app'
  else:
   m=re.fullmatch(r'signed-installed-'+family+r'-(nsis|msi|deb|appimage|rpm)-'+('from-' if family=='windows' else '')+r'(1\.6\.[01])',name); assert m,name
   installer,legacy=m.groups();platform=family+'-x64'
  matches=[j for j in jobs if j['conclusion']=='success' and legacy in j['name'] and (platform in j['name'] if family=='macos' else installer in j['name'])]
  # Reruns copy prior successes under new IDs. Select the physical upload,
  # then retain its original (lowest attempt) job rather than relabeling it.
  matches=[j for j in matches if any(st['conclusion']=='success' and st['name']==('Upload observed evidence only' if family=='windows' else 'Run actions/upload-artifact@v4') and st['started_at']<=artifact['created_at']<=st['completed_at'] for st in j['steps'])]
  physical={json.dumps({k:j[k] for k in ['name','runner_id','started_at','completed_at','steps']},sort_keys=True) for j in matches}
  assert len(physical)==1,(name,[(j['id'],j['run_attempt']) for j in matches])
  job=min(matches,key=lambda j:(j['run_attempt'],j['id']))
  assert job['run_id']==run['id'] and job['head_sha']==run['head_sha']
  if family=='macos':assert source['selected'][name]=={'jobId':job['id'],'artifactId':artifact['id']}
  attempt=run if job['run_attempt']==run['run_attempt'] else json.loads((data_root/f'{family}-attempt-{job["run_attempt"]}.json').read_text())
  assert attempt['id']==run['id'] and attempt['run_attempt']==job['run_attempt'] and attempt['status']=='completed'
  assert attempt['head_sha']==run['head_sha']
  job=dict(job,original_attempt_conclusion=attempt['conclusion'])
  assert artifact['workflow_run']['id']==run['id']
  folder=data_root/family/name
  reportfile=folder/'results.json';report=json.loads(reportfile.read_text())
  assert report['subsetStatus']=='passed',name
  assert not any(report.get(k) for k in ['error','cleanupError','cleanupErrors','creativeServerErrors']),name
  if family=='macos':
   assert report['platform']==platform and report['kind']=='real-installed-macos-subset'
   assert report['manualTransition']['fromVersion']==legacy and report['manualTransition']['toVersion']=='1.7.6' and report['manualTransition']['status']=='passed'
  else:
   assert report['installerType']==installer
   assert report['kind']==('real-installed-linux-subset' if family=='linux' else 'real-installed-app-subset')
   if family=='windows':assert report['platform']==platform
   assert report['legacyIdentity']['version']==legacy
   if family=='linux':assert report['legacy']['version']==legacy
   else:assert report['manualTransition']['fromVersion']==legacy and report['manualTransition']['status']=='passed'
  assert report['target']==candidate,name
  assert report['base']['runId']=='52314778564' and report['base']['commit']=='20386357dbcda09f8cc17a1437fafd1808b7cefb'
  checks=report['checks'];assert all(v=='passed' for v in checks.values()),name
  mapping={'download':['download'],'signature':['nativeSignature'],'install':['install'],'restart':['automaticRestart'],'corruptPackage':['corrupt'],'networkFailure':['interrupted','missing'],'retry':['sameInstallationRetry'],'centralFeedAfterUpgradeWithApiBlocked':['centralFeedAfterUpgradeWithApiBlocked']}
  if family=='macos':
   mapping.update(version=['exactSignedTargetBytes'],dataPreservation=['creativeImageProjectPreservation','welcomePreferencePreserved'],installFailure=['validSignedPackageStagingPermissionDenied'],businessAttribution=['nativeBusinessAttribution'])
   extra=['publishedLegacyManualTransition','legacyCreativeImageProjectPreservation','nativeTitlebarClearance']
   assert report['installedTarget']['version']=='1.7.7'
  else:
   mapping.update(version=['version'],dataPreservation=['sqliteProviderAndWebviewPreference','creativeImageLayerOcrTaskPreservation'],installFailure=['validPackageInstallPermissionDenied' if family=='linux' else 'validSignedPackageStagingPermissionDenied'],businessAttribution=['targetNativeBusinessAttribution','installedDesktopAttributionSynthetic'])
   extra=['nativeSeedream55Synthetic','installedProxyUserIsolationAndRecovery'] if family=='linux' else ['nativeSeedream55Synthetic','installedProxyCredentialsAndRecovery','nativeBalanceWebviewBoundaries']
   assert report['targetIdentity']['build']['commit']==candidate['commit'] and report['targetIdentity']['version']=='1.7.7'
  for names in [*mapping.values(),extra]:
   for check in names:assert checks.get(check)=='passed',(name,check)
  screen=folder/'10-central-feed-up-to-date-api-blocked.png';assert screen.is_file() and screen.stat().st_size>1000
  assert not artifact['expired'];assert artifact['workflow_run']['head_sha']==run['head_sha']
  archive=data_root/family/(name+'.zip')
  assert 'sha256:'+sha(archive)==artifact['digest']
  with zipfile.ZipFile(archive) as z:
   assert len(z.namelist())==len(set(z.namelist()))
   assert z.read('results.json')==reportfile.read_bytes()
   assert z.read(screen.name)==screen.read_bytes()
  records.append({'platform':platform,'installer':installer,'legacy':legacy,'folder':folder,'name':name,'run':run,'job':job,'artifact':artifact,'report':report,'reportfile':reportfile,'screen':screen,'mapped':{k:'passed' for k in required}})
assert len(records)==14,len(records)
assert len({(r['platform'],r['installer'],r['legacy']) for r in records})==14
for p,types in platforms.items():
 for t in types:assert sorted(r['legacy'] for r in records if r['platform']==p and r['installer']==t)==['1.6.0','1.6.1']
# No output is written until the complete raw evidence set has passed structural checks.
output.mkdir(parents=True,exist_ok=True)
proof={**candidate,'status':'passed','signingKey':'existing-channel-key','reviewer':'Codex, reviewed original installed upgrade reports, screenshots and exact candidate bytes with independent reviewers; synthetic providers','completedAt':datetime.now(timezone.utc).isoformat(),'platforms':[]}
for p,types in platforms.items():
 installers=[]
 for t in types:
  evidence=[]
  for r in sorted([r for r in records if r['platform']==p and r['installer']==t],key=lambda r:r['legacy']):
   dest=output/(r['name']+'.json');shutil.copy2(r['reportfile'],dest)
   sd=output/(r['name']+'-central-feed.png');shutil.copy2(r['screen'],sd)
   evidence.append({'fromVersion':r['legacy'],'runId':str(r['run']['id']),'runConclusion':r['run']['conclusion'],'runAttempt':r['job']['run_attempt'],'runAttemptConclusion':r['job']['original_attempt_conclusion'],'jobId':str(r['job']['id']),'jobConclusion':r['job']['conclusion'],'harnessCommit':r['run']['head_sha'],'centralFeedScreenshotSha256':sha(sd),'artifact':r['name'],'artifactId':str(r['artifact']['id']),'artifactDigest':r['artifact']['digest'],'artifactResultSha256':sha(dest),'resultSha256':sha(dest),'evidence':str(dest.relative_to(repo)),'checks':r['report']['checks'],'mappedChecks':r['mapped']})
  installers.append({'type':t,'status':'passed','method':'signed-update','fromVersion':'1.7.6','toVersion':'1.7.7','checks':{k:'passed' for k in required},'legacySourceVersions':['1.6.0','1.6.1'],'sourceEvidence':evidence,'evidence':'; '.join(e['evidence'] for e in evidence)})
 proof['platforms'].append({'platform':p,'kind':'real-installed-app','status':'passed','method':'signed-update','fromVersion':'1.7.6','toVersion':'1.7.7','checks':{k:'passed' for k in required},'installers':installers,'evidence':'; '.join(i['evidence'] for i in installers)})
proof['macosRunAudit']=mac_audit
proof['macosSourceSelection']=selection['sources']
for item in proof['macosSourceSelection']:item.pop('root',None)
proof['scope']={
 'updateDiscovery':'Synthetic isolated HTTPS on disposable CI hosts; unchanged official-key installed binaries, native verification and automatic restart.',
 'legacyTransition':'Published 1.6.0 and 1.6.1 manually transition to published 1.7.6, then signed-update to exact 1.7.7 candidate bytes; GitHub releases/latest API blocked for central feed checks.',
 'proxySecurity':'Linux second Unix UID, private file denial, forwarding route authentication, origin/tool isolation, revocation and recovery; Windows installed repeated takeover/recovery and balance WebView boundaries. Separate Windows standard-user Rust entry regression is not counted as installed-app evidence.',
 'macos27Visual':'Not accepted for visible rendering: the unselected xcode-27 run has blank content screenshots for legacy, baseline and candidate despite successful functional/AX assertions. Cause remains undetermined; it does not replace any of the four selected Mac visual paths.',
 'macosData':'Serialized image project and welcome preference retained; target native generation carries ch=3 and titlebar clearance is checked.',
 'windowsLinuxData':'1.7.6 synthetic Seedream projects, layers, OCR, pixels, tasks, providers and preferences survive restart. 1.7.7 synthetic generation verifies 2048x2048 and ch=3.',
 'installFailure':'Real temporary staging-directory permission denial on Mac/Windows; installed-directory/package-manager permission denial on Linux; retry on the same installation. Arbitrary external installer failures and privileged final Mac replacement failure are not covered.',
 'provider':'Synthetic providers only; no new paid calls, real model-quality or production billing claim.',
 'rawReportLimitations':'Raw reports preserve officialAcceptance=false, original signingKey labels and remaining arrays. This reviewed gate covers only explicitly checked behavior and exact candidate identity.',
 'notClaimed':['All model availability or output quality','Production billing and real Gist credentials','Apple Developer ID/notarization or Windows Authenticode','Every historical project format or arbitrary system failure','Isolation against processes already able to read the same user private credentials']}
(repo/'docs/development/update-acceptance/v1.7.7.json').write_text(json.dumps(proof,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'reports':len(records),'candidateRun':candidate['runId'],'candidateSha':candidate['commit'],'output':str(output)}))
