"""Resolve an artifact to actual execution, not copied success from rerun metadata."""
import json,re
from datetime import datetime


def macos_job_name(workflow_source,platform,legacy,runner_label):
 # Derive labels from the pinned harness matrix, not latest branch or guesses.
 lines=[l for l in workflow_source.splitlines() if 'include: ${{ fromJSON' in l]
 assert len(lines)==1
 matrices=[json.loads(v) for v in re.findall(r"'([^']+)'",lines[0]) if v.startswith('[') and v.endswith(']')]
 assert any(row=={'os':runner_label,'platform':platform,'legacy':legacy} for matrix in matrices for row in matrix),'Report runner is not in pinned workflow matrix'
 return f'signed-candidate-macos / installed-control ({runner_label}, {platform}, {legacy})'

def timestamp(value):
 return datetime.fromisoformat(value.replace('Z','+00:00'))

def execution_fingerprint(job):
 return json.dumps({key:job.get(key) for key in ['name','runner_id','runner_name','started_at','completed_at']} | {
  'steps':[{key:step.get(key) for key in ['number','name','status','conclusion','started_at','completed_at']} for step in job['steps']]
 },sort_keys=True)

def resolve_job(artifact,jobs,job_name):
 created=timestamp(artifact['created_at']);matches=[]
 for job in jobs:
  if job['name']!=job_name or job['status']!='completed' or job['conclusion']!='success':continue
  assert job['run_id']==artifact['workflow_run']['id']
  assert job['head_sha']==artifact['workflow_run']['head_sha']
  uploads=[s for s in job['steps'] if 'actions/upload-artifact@' in s['name'] and s['conclusion']=='success'
   and s.get('started_at') and s.get('completed_at') and timestamp(s['started_at'])<=created<=timestamp(s['completed_at'])]
  if len(uploads)==1:matches.append(job)
  elif len(uploads)>1:raise AssertionError('Artifact creation matches multiple upload steps')
 assert matches,'No successful execution uploaded this artifact'
 groups={}
 for job in matches:groups.setdefault(execution_fingerprint(job),[]).append(job)
 assert len(groups)==1,'Ambiguous different physical executions for artifact'
 equivalent=next(iter(groups.values()))
 original=min(equivalent,key=lambda j:(j['run_attempt'],j['id']))
 assert original.get('runner_id') not in [None,0]
 return original,[j['id'] for j in equivalent if j['id']!=original['id']]

if __name__=='__main__':
 from pathlib import Path
 import subprocess
 from copy import deepcopy
 root=Path('/tmp/tuzi-177-upgrades')
 jobs=json.loads((root/'macos-jobs.json').read_text())['jobs'];artifacts=json.loads((root/'macos-artifacts.json').read_text())['artifacts']
 run=json.loads((root/'macos-run.json').read_text());workflow=subprocess.check_output(['git','show',run['head_sha']+':.github/workflows/signed-candidate-macos.yml'],cwd='/Users/sdy09/Documents/tuzi-switch',text=True)
 results=[]
 for artifact in artifacts:
  name=artifact['name']
  if not name.startswith('signed-installed-macos-'):continue
  platform=name.split('signed-installed-macos-')[1].split('-from-')[0];legacy=name.split('-from-')[1]
  report=json.loads((root/'macos'/name/'results.json').read_text())
  job_name=macos_job_name(workflow,platform,legacy,report['runner']['label'])
  job,inherited=resolve_job(artifact,jobs,job_name)
  results.append({'artifact':name,'artifactId':artifact['id'],'createdAt':artifact['created_at'],'jobId':job['id'],'runAttempt':job['run_attempt'],'copiedSuccessJobIds':inherited})
 assert len(results)>=3
 # Replayed metadata must not be mistaken for another execution.
 sample=next(a for a in artifacts if a['name'].endswith('macos-x64-from-1.6.0'))
 canonical=next(j for j in jobs if j['id']==164970291403)
 copy=deepcopy(canonical);copy['id']=999;copy['run_attempt']=3
 chosen,inherited=resolve_job(sample,[copy,canonical],canonical['name']);assert chosen['id']==canonical['id'] and inherited==[999]
 other=deepcopy(copy);other['runner_id']=12345
 try:resolve_job(sample,[other,canonical],canonical['name'])
 except AssertionError:pass
 else:raise AssertionError('Ambiguous execution accepted')
 later=deepcopy(sample);later['created_at']='2027-01-02T09:59:00Z'
 try:resolve_job(later,[canonical],canonical['name'])
 except AssertionError:pass
 else:raise AssertionError('Unrelated upload time accepted')
 Path('/tmp/tuzi-177-evidence-independent/macos-job-provenance.json').write_text(json.dumps({'records':results,'syntheticChecks':['inherited record resolves to original attempt','ambiguous different execution rejected','unmatched artifact timestamp rejected']},indent=2)+'\n')
 print(json.dumps(results,indent=2))
