"""Require terminal Mac runs and preserve every failed execution; no output writes."""
import json, subprocess, hashlib, zipfile, sys
sys.path.insert(0, "/tmp/tuzi-177-evidence-independent")
from upload_log_provenance import resolve_uploaded_artifact
from pathlib import Path
ROOT=Path('/tmp/tuzi-177-upgrades/macos-runs')
EXPECTED={'53270640764':'442c9a4c5f0f4a38cd4b7882655fe0473950cae1','53275273798':'adf77e08129c8b3037e67fd98563dfee4f30a0a4','53276762311':'adf77e08129c8b3037e67fd98563dfee4f30a0a4','53281034847':'b8d322dc6b47a8f21c5fb31f81ad6f3c183e1284'}
def validate():
 audit=[]
 for runid,commit in EXPECTED.items():
  folder=ROOT/runid
  run=json.loads((folder/'macos-run.json').read_text())
  jobmeta=json.loads((folder/'macos-jobs.json').read_text());jobs=jobmeta['jobs']
  assert jobmeta['total_count']==len(jobs)==len({j['id'] for j in jobs})
  artmeta=json.loads((folder/'macos-artifacts.json').read_text());artifacts=artmeta['artifacts']
  assert artmeta['total_count']==len(artifacts)==len({a['id'] for a in artifacts})
  assert str(run['id'])==runid and run['head_sha']==commit
  assert run['repository']['full_name']=='AiW520/tuzi-switch'
  assert run['path']=='.github/workflows/unified-release.yml' and run['event']=='workflow_dispatch'
  assert run['status']=='completed' and run['conclusion'] in ['success','failure','cancelled']
  relevant=[j for j in jobs if j['name'].startswith('signed-candidate-macos /')]
  assert relevant
  excluded=[]
  for job in relevant:
   assert job['run_id']==run['id'] and job['head_sha']==commit and job['status']=='completed'
   if job['conclusion']=='success':
    assert job['runner_id'] and job['runner_name'] and job['steps']
    assert all(s['conclusion'] in ['success','skipped'] for s in job['steps'])
    continue
   assert 'installed-control' in job['name'] and 'macos-arm64' in job['name']
   assert job['conclusion']=='cancelled' and not job['runner_name'] and job['steps']==[],job['id']
   assert job['check_run_url']==f'https://api.github.com/repos/AiW520/tuzi-switch/check-runs/{job["id"]}'
   capacity_job=job
   inherited_from=None
   if job['runner_id'] is None:
    # GitHub copies an unselected old cancellation with a new job ID and a
    # rerun start time later than its retained old completion time.
    assert job['started_at']>job['completed_at']
    assert job.get('runner_group_id') is None and not job.get('runner_group_name')
    assert json.loads((folder/f'annotations-{job["id"]}.json').read_text())==[]
    attempt=json.loads((folder/f'macos-attempt-{job["run_attempt"]}.json').read_text())
    assert attempt['id']==run['id'] and attempt['run_attempt']==job['run_attempt'] and attempt['head_sha']==commit and attempt['status']=='completed'
    assert job['started_at']>=attempt['run_started_at']
    originals=[j for j in relevant if j['run_attempt']<job['run_attempt'] and j['run_id']==job['run_id'] and j['head_sha']==job['head_sha'] and j['labels']==job['labels'] and j['started_at']<=j['completed_at'] and j['name']==job['name'] and j['completed_at']==job['completed_at'] and j['conclusion']=='cancelled' and j['runner_id']==0 and not j['runner_name'] and j['steps']==[]]
    assert len(originals)==1,'Copied cancellation needs exactly one original capacity record'
    capacity_job=originals[0];inherited_from=capacity_job['id']
   assert capacity_job['runner_id']==0
   assert capacity_job['check_run_url']==f'https://api.github.com/repos/AiW520/tuzi-switch/check-runs/{capacity_job["id"]}'
   annotations=json.loads((folder/f'annotations-{capacity_job["id"]}.json').read_text())
   assert any(x['annotation_level']=='failure' and x['message']=='The job was not acquired by Runner of type hosted even after multiple attempts' for x in annotations)
   assert any(x['annotation_level']=='notice' and x['message']=='Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.' for x in annotations)
   assert all(f'/blob/{commit}/' in x['blob_href'] for x in annotations)
   excluded.append({'jobId':job['id'],'runAttempt':job['run_attempt'],'conclusion':job['conclusion'],'reason':'Inherited original capacity cancellation; no new execution' if inherited_from else 'GitHub-hosted ARM capacity; no runner and no steps','inheritedFromJobId':inherited_from,'annotations':annotations})
  if run['conclusion']!='success':assert excluded
  candidate=json.loads(Path('/tmp/tuzi-177-candidate-53262352066/candidate.json').read_text())
  observed=[];artifact_provenance=[]
  for artifact in artifacts:
   name=artifact['name']
   if not name.startswith('signed-installed-macos-'):continue
   assert not artifact['expired'] and artifact['workflow_run']['id']==run['id'] and artifact['workflow_run']['head_sha']==commit
   archive=folder/'macos'/(name+'.zip');reportfile=folder/'macos'/name/'results.json'
   assert archive.stat().st_size==artifact['size_in_bytes']
   assert 'sha256:'+hashlib.sha256(archive.read_bytes()).hexdigest()==artifact['digest']
   with zipfile.ZipFile(archive) as z:assert z.read('results.json')==reportfile.read_bytes()
   report=json.loads(reportfile.read_text())
   assert report['kind']=='real-installed-macos-subset' and report['subsetStatus']=='passed',name
   assert report['target']==candidate and report['base']['commit']=='20386357dbcda09f8cc17a1437fafd1808b7cefb' and report['base']['runId']=='52314778564'
   assert not any(report.get(k) for k in ['error','cleanupError','cleanupErrors','creativeServerErrors']),name
   assert report['checks'] and all(v=='passed' for v in report['checks'].values()),name
   platform=report['platform'];legacy=report['manualTransition']['fromVersion'];label=report['runner']['label']
   assert name==f'signed-installed-macos-{platform}-from-{legacy}'
   jobname=f'signed-candidate-macos / installed-control ({label}, {platform}, {legacy})'
   original,copies,provenance=resolve_uploaded_artifact(artifact,relevant,jobname,archive)
   observed.extend([original['id'],*copies])
   artifact_provenance.append({'artifactId':artifact['id'],'jobId':original['id'],**provenance})
  assert {j['id'] for j in relevant if 'installed-control' in j['name'] and j['conclusion']=='success'}==set(observed),'Every successful actual Mac execution needs a clean original report, including unselected duplicates'
  audit.append({'runId':runid,'harnessCommit':commit,'runAttempt':run['run_attempt'],'runConclusion':run['conclusion'],'excludedUnexecutedJobs':excluded,'artifactProvenance':artifact_provenance})
 old=EXPECTED['53270640764']
 paths=['scripts/signed-macos-upgrade.py','scripts/signed_candidate_identity.py','scripts/signed_creative_webdriver.py','scripts/verify-signed-linux-pair.mjs','scripts/signed-candidate-pair.json','scripts/signed-candidate-pair.mjs','scripts/release-channel.cjs','scripts/update-acceptance.mjs','scripts/updater-assets.mjs','scripts/release-repository.cjs']
 workflow='.github/workflows/signed-candidate-macos.yml'
 content=lambda sha:subprocess.check_output(['git','show',f'{sha}:{workflow}'],cwd='/Users/sdy09/Documents/tuzi-switch').decode()
 # Runner choice only changes workflow inputs and the single matrix line.
 # All permissions, jobs, dependencies, steps and assertions remain exact.
 invariant=lambda text:'\n'.join(l for l in text[text.index('permissions:\n'):].splitlines() if 'include: ${{ fromJSON' not in l)
 for new in set(EXPECTED.values())-{old}:
  assert subprocess.check_output(['git','diff','--name-only',old,new,'--',*paths],cwd='/Users/sdy09/Documents/tuzi-switch').strip()==b''
  assert invariant(content(old))==invariant(content(new))
 return audit
if __name__=='__main__':print(json.dumps(validate(),indent=2))
