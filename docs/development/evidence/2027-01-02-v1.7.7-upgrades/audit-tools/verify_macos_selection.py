"""Independently verify explicit cross-run Mac selections. No repository writes."""
import json,runpy
from pathlib import Path
from resolve_copied_capacity import resolve as resolve_capacity_copy
ROOT=Path('/tmp/tuzi-177-upgrades/macos-runs')
REVIEW=Path('/tmp/tuzi-177-evidence-independent')
EXPECTED={'53270640764':'442c9a4c5f0f4a38cd4b7882655fe0473950cae1','53275273798':'adf77e08129c8b3037e67fd98563dfee4f30a0a4','53276762311':'adf77e08129c8b3037e67fd98563dfee4f30a0a4','53281034847':'b8d322dc6b47a8f21c5fb31f81ad6f3c183e1284'}
selection=json.loads(Path('/tmp/tuzi-177-macos-selection.json').read_text())
assert selection['status'] in ['complete-awaiting-independent-review','reviewed-complete'],'Selection still pending: no review result may be produced'
required={f'signed-installed-macos-macos-{arch}-from-{legacy}' for arch in ['arm64','x64'] for legacy in ['1.6.0','1.6.1']}
seen=set();selected_ids=set()
for source in selection['sources']:
 rid=source['runId'];assert source['harnessCommit']==EXPECTED[rid]
 assert Path(source['root']).resolve()==(ROOT/rid).resolve()
 assert source['selected']
 for name,entry in source['selected'].items():
  assert name in required and name not in seen;seen.add(name)
  assert set(entry)=={'jobId','artifactId'}
  ident=(rid,entry['jobId'],entry['artifactId']);assert ident not in selected_ids;selected_ids.add(ident)
assert seen==required
# Audit the complete attempted population, not merely selected successes.
for rid,commit in EXPECTED.items():
 folder=ROOT/rid;run=json.loads((folder/'macos-run.json').read_text());raw=json.loads((folder/'macos-jobs.json').read_text());jobs=raw['jobs']
 assert raw['total_count']==len(jobs) and len({j['id'] for j in jobs})==len(jobs),'Incomplete or duplicate job inventory'
 assert {j['run_attempt'] for j in jobs}==set(range(1,run['run_attempt']+1)),'Missing attempt inventory'
 assert str(run['id'])==rid and run['head_sha']==commit and run['status']=='completed'
 for job in jobs:
  assert job['run_id']==run['id'] and job['head_sha']==commit
  if not job['name'].startswith('signed-candidate-macos /'):continue
  assert job['status']=='completed'
  if job['conclusion']=='success':
   assert job['runner_id']>0 and job['runner_name'] and job['steps']
   assert all(st['conclusion'] in ['success','skipped'] for st in job['steps'])
  else:
   if job['runner_id'] is None:
    annotations={j['id']:json.loads((folder/f'annotations-{j["id"]}.json').read_text()) for j in jobs if j['conclusion']=='cancelled'}
    resolve_capacity_copy(job,jobs,annotations)
   else:
    assert job['conclusion']=='cancelled' and job['runner_id']==0 and job['runner_name']=='' and job['steps']==[]
   assert job['check_run_url']==f'https://api.github.com/repos/AiW520/tuzi-switch/check-runs/{job["id"]}'
# Parent audit additionally binds capacity annotations and source equivalence.
audit=runpy.run_path('/tmp/tuzi-177-macos-audit.py')['validate']()
base_source=(REVIEW/'verify_macos_evidence.py').read_text().split("(review/('macos-review.json'")[0]
records=[]
for source in selection['sources']:
 code=base_source.replace("root=Path('/tmp/tuzi-177-upgrades')",'root=Path('+repr(source['root'])+')')
 code=code.replace("approved=load(root/'approved-runs.json')['macos']",'approved='+repr({'runId':source['runId'],'harnessCommit':source['harnessCommit']}))
 code=code.replace(" if not name.startswith('signed-installed-macos-'):continue",' if name not in '+repr(set(source['selected']))+':continue')
 ns={'__name__':'independent_mixed_review'};exec(compile(code,'selected-source-review','exec'),ns)
 assert len(ns['records'])==len(source['selected'])
 for record in ns['records']:
  chosen=source['selected'][record['artifact']]
  assert int(record['jobId'])==chosen['jobId'] and int(record['artifactId'])==chosen['artifactId']
  records.append({**record,'runId':source['runId'],'harnessCommit':source['harnessCommit']})
assert len(records)==4
# Visual evidence is separately reviewed and bound to exact artifact/report/screens.
prior=json.loads((REVIEW/'macos-partial-review.json').read_text())
fourth=json.loads((REVIEW/'macos15-fourth-review.json').read_text())
assert fourth['status']=='passed-eligible-selected-path' and fourth['visualReview']['status']=='passed'
visual_records={(prior['runId'],r['artifactId']):r for r in prior['records']}
visual_records[(fourth['runId'],fourth['record']['artifactId'])]=fourth['record']
for record in records:
 assert record['runId']!='53281034847','xcode27 visual-inconclusive cannot be selected'
 visual=visual_records[(record['runId'],record['artifactId'])]
 for field in ['jobId','runAttempt','artifactDigest','rawResultSha256','centralScreenshotSha256']:
  assert record[field]==visual[field],('Visual evidence no longer matches selected bytes',field)
result={'status':'selected-path-bytes-assertions-and-visuals-passed','scope':'four explicitly selected real installed Mac upgrades from equivalent fixed harnesses','candidateCommit':'8fa43a1ec6d9df5108f2973acc12768ca18abc62','candidateRunId':'53262352066','records':records,'runAudit':audit,'visualReview':'Original three and new macOS15 fourth path visually reviewed; exact artifacts/report and central screenshot hashes bound to independent review records','limitations':['Synthetic providers only','Staging permission failure only; no privileged final replacement failure claim','Raw officialAcceptance=false and remaining arrays retained','Paths retain their actual runner labels; no claim every path ran on every OS version','Unselected xcode27 run preserved as visual-inconclusive: blank old/base/candidate screenshots, cause unresolved; macOS27 visual acceptance not complete']}
(REVIEW/'macos-mixed-byte-review.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps({'status':result['status'],'paths':len(records)}))
