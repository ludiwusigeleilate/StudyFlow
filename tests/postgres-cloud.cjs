'use strict';
const assert=require('node:assert/strict');
const {createCloudService,validateCloudConfiguration}=require('../electron/cloud-service.cjs');

const LEGACY_URL='http://112.126.94.188';
const LEGACY_ENV='postgres-4273ae2b41919405b1c49be8273a482f';
const USER_ID='c859209e-9ac0-4ebb-b1df-46f3c39af79f';

function response(data,status=200){return {ok:status>=200&&status<300,status,text:async()=>data===undefined?'':JSON.stringify(data)};}

(async()=>{
  // 旧版保存的 HTTP 学习服务器地址 + 原 envId 可以继续使用；没有原 envId 的明文地址仍被拒绝。
  const legacy={provider:'postgres',url:LEGACY_URL,envId:LEGACY_ENV,anonKey:'studyflow-public'};
  assert.deepEqual(validateCloudConfiguration(legacy),legacy,'legacy self-hosted configuration keeps its workspace identity');
  assert.match(validateCloudConfiguration({provider:'postgres',url:LEGACY_URL}).error,/服务器地址/,'new plaintext public servers are rejected');
  assert.equal(validateCloudConfiguration({provider:'postgres',url:'https://112.126.94.188'}).envId,LEGACY_ENV,'HTTPS server uses the same stable identity');

  const base={tasks:[{id:1,title:'408 链表',subject:'408',minutes:60,done:false,actual:0,priority:'高',start:'',end:'',due:'2026-12-31',seriesId:'s-1'}],
    notes:[],sessions:[],checkins:[]};
  let remoteRow={payload:base,updated_at:'2026-12-29T10:53:27.934000+00:00'};
  const events=[],requests=[];
  let uploads=0;
  async function fakeFetch(url,options={}){
    requests.push({url,options});
    const parsed=new URL(url);
    if(parsed.pathname==='/auth/v1/token'&&parsed.searchParams.get('grant_type')==='refresh_token'){
      assert.equal(JSON.parse(options.body).refresh_token,'old-refresh');
      return response({access_token:'mock.access.token',refresh_token:'new-refresh',user:{id:USER_ID,email:'user@example.com'},expires_in:3600});
    }
    if(parsed.pathname==='/auth/v1/logout')return response({});
    if(parsed.pathname==='/rest/v1/studyflow_snapshots'){
      const auth=options.headers?.Authorization;
      if(options.method==='GET'){assert.equal(auth,'Bearer mock.access.token');return response([remoteRow]);}
      if(options.method==='PATCH'||options.method==='POST'){
        uploads++;
        const body=JSON.parse(options.body);
        remoteRow={payload:body.payload,updated_at:body.updated_at};
        return response([{updated_at:remoteRow.updated_at}]);
      }
    }
    throw new Error('unexpected request '+url);
  }

  const service=createCloudService({fetchImpl:fakeFetch,onSessionChanged:record=>events.push(record)});
  const anonKey=`a.${Buffer.from(JSON.stringify({role:'anon',sub:'anon',aud:'studyflow-demo'})).toString('base64url')}.b`;
  assert.equal(service.configure({provider:'cloudbase',envId:'studyflow-demo',anonKey},{publicProject:true}).ok,true);
  const switched=service.configure(legacy,{publicProject:true});
  assert.equal(switched.ok,true,'publisher CloudBase can be replaced by a legacy saved self-hosted server');
  assert.equal(service.status().provider,'postgres');
  assert.equal(service.status().envId,LEGACY_ENV);

  const stored={...legacy,refreshToken:'old-refresh',userId:USER_ID,email:'user@example.com'};
  assert.equal(service.matchesConfiguration(stored),true);
  assert.equal(service.restoreOffline(stored),true,'saved legacy session opens its account workspace before network access');
  assert.equal(service.status().user.id,USER_ID);
  assert.equal(service.status().offlineSession,true);

  const unchanged=await service.sync({snapshot:base,base:{updatedAt:remoteRow.updated_at,snapshot:base}});
  assert.equal(unchanged.ok,true);
  assert.equal(unchanged.changed,false);
  assert.equal(uploads,0,'identical local and remote content does not overwrite cloud');
  assert.equal(service.acknowledgePull(unchanged.updatedAt).ok,true,'base timestamp can be acknowledged after a read-only sync');
  assert(events.some(record=>record?.provider==='postgres'&&record.refreshToken==='new-refresh'&&record.userId===USER_ID),
    'refreshed token and user identity are handed to the secure session store');

  // PostgreSQL JSONB 会重排对象键；拉回的快照键序不同但内容一致时不能触发上传。
  remoteRow={payload:{...base,tasks:[{seriesId:'s-1',due:'2026-12-31',priority:'高',actual:0,done:false,minutes:60,subject:'408',end:'',start:'',title:'408 链表',id:1}]},
    updated_at:remoteRow.updated_at};
  const keyOrder=await service.sync({snapshot:base,base:{updatedAt:remoteRow.updated_at,snapshot:base}});
  assert.equal(keyOrder.ok,true);
  assert.equal(keyOrder.changed,false,'JSONB key order alone is not a local or remote change');
  assert.equal(uploads,0,'reordered JSON keys must not overwrite the cloud snapshot');

  const edited={...base,tasks:[{...base.tasks[0],title:'修改后的任务'}]};
  const synced=await service.sync({snapshot:edited,base:{updatedAt:remoteRow.updated_at,snapshot:base}});
  assert.equal(synced.ok,true);
  assert.equal(synced.snapshot.tasks[0].title,'修改后的任务');
  assert.equal(synced.snapshot.tasks[0].seriesId,'s-1','v4 extras survive the cloud round-trip');
  assert.equal(uploads,1,'local edits upload through the self-hosted REST endpoint');
  assert(requests.some(request=>request.url.startsWith(LEGACY_URL)),'requests use the legacy server address');

  const out=await service.signOut();
  assert.equal(out.ok,true);
  assert.equal(events.at(-1),null,'sign-out clears the stored session');
  console.log('PASS POSTGRES CLOUD: legacy self-hosted server identity, offline session restore and sync');
})().catch(error=>{console.error(error);process.exitCode=1;});
