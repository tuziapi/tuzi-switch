import test from 'node:test';
import assert from 'node:assert/strict';
import { distributionSource } from './distribution-source.mjs';
const metadata = { repository: 'tuziapi/tuzi-switch', tag: 'v1.6.9', downloads: [{href:'https://github.com/tuziapi/tuzi-switch/releases/download/v1.6.9/test.dmg',sha256:'a'.repeat(64)}] };
const acceptance = {status:'passed',delivery:'signed-update',releaseRepository:metadata.repository,tag:metadata.tag,commit:'b'.repeat(40),runId:'123',files:{'test.dmg':'a'.repeat(64)}};
test('current provenance replaces stale release and obsolete installer while preserving attribution',()=>{
 const result=distributionSource({repository:'original/source',currentDistribution:{release:'v1.6.8',macosInstaller:{version:'1.6.8'}}},metadata,acceptance,'c'.repeat(40));
 assert.equal(result.repository,'original/source');assert.equal(result.currentDistribution.release,'v1.6.9');assert.equal(result.currentDistribution.clientSourceCommit,acceptance.commit);assert.equal(result.currentDistribution.macosInstaller,undefined);
});
test('provenance rejects unaccepted, mismatched and incomplete release identities',()=>{
 for(const change of [{status:'pending'},{tag:'v1.6.8'},{commit:'bad'},{runId:''},{releaseRepository:'other/repo'},{files:{}}]) assert.throws(()=>distributionSource({},metadata,{...acceptance,...change},'c'.repeat(40)));
 assert.throws(()=>distributionSource({},metadata,acceptance,''));
});
