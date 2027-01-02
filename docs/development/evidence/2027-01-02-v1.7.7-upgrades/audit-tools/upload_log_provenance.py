"""Strict upload-time resolver, plus ONE independently pinned log exception.

API: resolve_uploaded_artifact(artifact, jobs, job_name, archive_path,
                              log_path=PINNED_LOG_PATH)
Returns (original_job, copied_job_ids, provenance_dict). This does not grant
visual acceptance. Other timestamp mismatches still fail closed.
"""
import hashlib
import re
from datetime import datetime, timedelta
from pathlib import Path
from resolve_artifact_job import resolve_job, execution_fingerprint, timestamp

PINNED_LOG_PATH = Path('/tmp/tuzi-177-evidence-independent/xcode27-job.log')
PIN = {
 'repository': 'AiW520/tuzi-switch', 'runId': 53281034847,
 'headSha': 'b8d322dc6b47a8f21c5fb31f81ad6f3c183e1284',
 'jobId': 165003666956, 'runAttempt': 1, 'runnerId': 1000006491,
 'jobName': 'signed-candidate-macos / installed-control (xcode-27, macos-arm64, 1.6.1)',
 'artifactId': 18458573574,
 'artifactName': 'signed-installed-macos-macos-arm64-from-1.6.1',
 'artifactSize': 1182976,
 'artifactDigest': 'sha256:0a472095a7f7f8c4a66418283a7c60e8b4728c2fac15ec725f4e3716fd6965aa',
 'logSha256': '73297c4aa16699754436495b471b9bfb21be07b71b6a24fc281b9450ca248cfe',
 'logSource': 'https://api.github.com/repos/AiW520/tuzi-switch/actions/jobs/165003666956/logs',
 'createdAt': '2027-01-02T10:00:44Z',
 'uploadStartedAt': '2027-01-02T10:00:41Z',
 'uploadCompletedAt': '2027-01-02T10:00:43Z',
}


def file_sha256(path):
 h = hashlib.sha256()
 with Path(path).open('rb') as source:
  for part in iter(lambda: source.read(1024*1024), b''): h.update(part)
 return h.hexdigest()


def _log_time(value):
 return datetime.fromisoformat(re.sub(r"(\.\d{6})\d+(?=Z$)",r"\1",value).replace("Z","+00:00"))


def _verify_log_block(raw, artifact, step, repository):
 """Semantic verification is separate so negative tests exercise each guard."""
 lines=[]
 for line in raw.splitlines():
  m=re.fullmatch(r'(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z) (.*)',line)
  if m: lines.append((m[1],m[2]))
 starts=[i for i,(_,message) in enumerate(lines) if message=='##[group]Run actions/upload-artifact@v4']
 assert len(starts)==1, 'Exactly one upload log section required'
 begin=starts[0]
 ends=[i for i in range(begin+1,len(lines)) if lines[i][1].startswith('##[group]') or lines[i][1]=='Post job cleanup.']
 assert ends, 'Upload log section needs a bounded end'
 block=lines[begin:ends[0]]
 start=timestamp(step['started_at']); end=timestamp(step['completed_at'])
 def one(message):
  hits=[(t,m) for t,m in block if m==message]
  assert len(hits)==1, 'Missing or duplicated exact upload field: '+message
  t=_log_time(hits[0][0]); assert start<=t<end+timedelta(seconds=1), 'Upload field outside step seconds'
  return hits[0][0]
 one('##[group]Run actions/upload-artifact@v4')
 name_time=one('  name: '+artifact['name'])
 digest_time=one('SHA256 digest of uploaded artifact zip is '+artifact['digest'].split(':',1)[1])
 final_time=one('Artifact '+artifact['name']+'.zip successfully finalized. Artifact ID '+str(artifact['id']))
 size_time=one('Artifact '+artifact['name']+' has been successfully uploaded! Final size is '+str(artifact['size_in_bytes'])+' bytes. Artifact ID is '+str(artifact['id']))
 url='https://github.com/'+repository+'/actions/runs/'+str(artifact['workflow_run']['id'])+'/artifacts/'+str(artifact['id'])
 url_time=one('Artifact download URL: '+url)
 assert _log_time(name_time)<_log_time(digest_time)<_log_time(final_time)<=_log_time(size_time)<=_log_time(url_time), 'Upload proof order is invalid'
 # This exception is only for finalization within the SAME rounded end second,
 # followed by the pinned one-second artifact-metadata lag. No general widening.
 assert _log_time(final_time).replace(microsecond=0)==end
 assert timestamp(artifact['created_at'])==end+timedelta(seconds=1)
 return final_time


def resolve_uploaded_artifact(artifact,jobs,job_name,archive_path,log_path=PINNED_LOG_PATH):
 archive_path=Path(archive_path)
 assert archive_path.stat().st_size==artifact['size_in_bytes'], 'ZIP size mismatch'
 assert 'sha256:'+file_sha256(archive_path)==artifact['digest'], 'ZIP digest mismatch'
 try:
  job,copies=resolve_job(artifact,jobs,job_name)
  return job,copies,{'method':'strict-upload-step-time-window'}
 except AssertionError as error:
  if str(error)!='No successful execution uploaded this artifact': raise
 # Explicit reviewed exception, not a caller-controlled timestamp tolerance.
 p=PIN
 assert artifact['id']==p['artifactId'] and artifact['name']==p['artifactName']
 assert artifact['size_in_bytes']==p['artifactSize'] and artifact['digest']==p['artifactDigest']
 assert artifact['created_at']==p['createdAt'] and not artifact['expired']
 assert artifact['workflow_run']['id']==p['runId'] and artifact['workflow_run']['head_sha']==p['headSha']
 assert artifact['url']==f'https://api.github.com/repos/{p["repository"]}/actions/artifacts/{p["artifactId"]}'
 assert job_name==p['jobName']
 matches=[j for j in jobs if j['id']==p['jobId']]; assert len(matches)==1
 job=matches[0]
 assert job['run_id']==p['runId'] and job['head_sha']==p['headSha']
 assert job['name']==p['jobName'] and job['run_attempt']==p['runAttempt']
 assert job['status']=='completed' and job['conclusion']=='success'
 assert job['runner_id']==p['runnerId'] and job['runner_name']
 assert job['url']+'/logs'==p['logSource']
 assert job['steps'] and all(s['status']=='completed' and s['conclusion'] in ['success','skipped'] for s in job['steps'])
 uploads=[s for s in job['steps'] if s['name']=='Run actions/upload-artifact@v4']; assert len(uploads)==1
 step=uploads[0]; assert step['conclusion']=='success'
 assert step['started_at']==p['uploadStartedAt'] and step['completed_at']==p['uploadCompletedAt']
 raw=Path(log_path).read_bytes(); assert hashlib.sha256(raw).hexdigest()==p['logSha256'], 'Pinned independently fetched job log changed'
 final_time=_verify_log_block(raw.decode('utf-8'),artifact,step,p['repository'])
 fingerprint=execution_fingerprint(job)
 equivalents=[j for j in jobs if j['run_id']==p['runId'] and j['head_sha']==p['headSha'] and j['status']=='completed' and j['conclusion']=='success' and execution_fingerprint(j)==fingerprint]
 original=min(equivalents,key=lambda j:(j['run_attempt'],j['id']))
 assert original['id']==p['jobId'], 'Pinned log must bind original physical execution'
 copies=[j['id'] for j in equivalents if j['id']!=p['jobId']]
 return job,copies,{
  'method':'independently-pinned-exact-original-job-upload-log',
  'jobLogSource':p['logSource'],'jobLogSha256':p['logSha256'],
  'artifactCreatedAt':artifact['created_at'],'uploadStepCompletedAt':step['completed_at'],
  'rawLogFinalizeAt':final_time,'metadataLagSeconds':1,
  'strictUploadWindowStatus':'rejected; exact log binding used; no general time-window widening',
  'visualStatus':'inconclusive; not an eligible selected visual source',
 }
