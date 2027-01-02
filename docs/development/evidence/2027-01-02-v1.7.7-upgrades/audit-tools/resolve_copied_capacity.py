"""Resolve one observed metadata-only cancellation to its verified original job."""
import json,copy
from pathlib import Path
from datetime import datetime
ROOT=Path('/tmp/tuzi-177-evidence-independent')
def ts(x):return datetime.fromisoformat(x.replace('Z','+00:00'))
def resolve(copyjob,jobs,annotations):
 assert copyjob['status']=='completed' and copyjob['conclusion']=='cancelled'
 assert copyjob['runner_id'] is None and copyjob['runner_name'] is None and copyjob['steps']==[]
 assert copyjob['runner_group_id'] is None and copyjob['runner_group_name'] is None
 assert copyjob['created_at']==copyjob['started_at'] and ts(copyjob['started_at'])>ts(copyjob['completed_at'])
 assert annotations.get(copyjob['id'])==[]
 assert copyjob['check_run_url']==f'https://api.github.com/repos/AiW520/tuzi-switch/check-runs/{copyjob["id"]}'
 matches=[]
 for job in jobs:
  if job['id']==copyjob['id']:continue
  if any(job.get(k)!=copyjob.get(k) for k in ['run_id','head_sha','head_branch','name','completed_at','labels']):continue
  if job['run_attempt']>=copyjob['run_attempt']:continue
  if job['status']!='completed' or job['conclusion']!='cancelled':continue
  if job['runner_id']!=0 or job['runner_name']!='' or job['steps']!=[]:continue
  if ts(job['started_at'])>ts(job['completed_at']):continue
  assert job['check_run_url']==f'https://api.github.com/repos/AiW520/tuzi-switch/check-runs/{job["id"]}'
  a=annotations.get(job['id'],[])
  if not any(x['annotation_level']=='failure' and x['message']=='The job was not acquired by Runner of type hosted even after multiple attempts' for x in a):continue
  if not any(x['annotation_level']=='notice' and x['message']=='Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.' for x in a):continue
  if not all('/blob/'+job['head_sha']+'/' in x['blob_href'] for x in a):continue
  matches.append(job)
 assert len(matches)==1,'Copy must bind exactly one originally cancelled unexecuted capacity job'
 return matches[0]
if __name__=='__main__':
 original=json.loads((ROOT/'original-capacity-164986179764.json').read_text());copied=json.loads((ROOT/'copied-capacity-164997008532.json').read_text());annotations={original['id']:json.loads(Path('/tmp/tuzi-177-upgrades/macos-runs/53275273798/annotations-164986179764.json').read_text()),copied['id']:json.loads((ROOT/'copied-capacity-164997008532-annotations.json').read_text())}
 assert resolve(copied,[original,copied],annotations)['id']==original['id']
 outcomes=[]
 def reject(label,edit):
  c=copy.deepcopy(copied);j=[copy.deepcopy(original)];a=copy.deepcopy(annotations);edit(c,j,a)
  try:resolve(c,j,a)
  except AssertionError:outcomes.append(label)
  else:raise AssertionError('FALSE PASS '+label)
 reject('normal forward timestamps',lambda c,j,a:c.update(started_at=c['completed_at'],created_at=c['completed_at']))
 reject('copy actually acquired a runner',lambda c,j,a:c.update(runner_id=123,runner_name='runner'))
 reject('copy has executed steps',lambda c,j,a:c.update(steps=[{'name':'test'}]))
 reject('different run',lambda c,j,a:c.update(run_id=99))
 reject('different harness',lambda c,j,a:c.update(head_sha='different'))
 reject('different path',lambda c,j,a:c.update(name='other path'))
 reject('different completion timestamp',lambda c,j,a:c.update(completed_at='2027-01-02T09:16:12Z'))
 reject('not earlier attempt',lambda c,j,a:j[0].update(run_attempt=c['run_attempt']))
 reject('original really failed',lambda c,j,a:j[0].update(conclusion='failure'))
 reject('original had steps',lambda c,j,a:j[0].update(steps=[{'name':'test'}]))
 reject('original lacks capacity annotation',lambda c,j,a:a.update({j[0]['id']:[]}))
 reject('copy carries other annotations',lambda c,j,a:a.update({c['id']:[{'message':'real failure'}]}))
 reject('ambiguous original',lambda c,j,a:(j.append({**j[0],'id':123,'check_run_url':'https://api.github.com/repos/AiW520/tuzi-switch/check-runs/123'}),a.update({123:a[j[0]['id']]})))
 result={'status':'passed','originalJobId':original['id'],'copiedJobId':copied['id'],'runId':copied['run_id'],'originalAttempt':original['run_attempt'],'copiedAttempt':copied['run_attempt'],'originalCompletedAt':original['completed_at'],'copyCreatedAt':copied['created_at'],'interpretation':'Inherited cancellation metadata only; not a new physical execution or new capacity timeout. Preserve both records; count original once.','negativeCasesRejected':outcomes}
 (ROOT/'copied-capacity-review.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
