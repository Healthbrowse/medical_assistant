import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountRequester} from '../dist/account-client.js';

const ownedSession=access_token=>({access_token,user:{id:'fixture-user'}});
function fixture(fetcher,{initial='initial-token',refresh}={}){
  let token=initial,refreshes=0,sessions=0;
  const client={auth:{
    async getSession(){sessions++;return {data:{session:token?ownedSession(token):null},error:null}},
    async refreshSession(){
      refreshes++;
      if(refresh)return refresh({setToken:value=>{token=value}});
      token='refreshed-token';return {data:{session:ownedSession(token)},error:null};
    }
  }};
  return {
    request:createAccountRequester({getClient:async()=>client,fetcher,origin:()=> 'https://site.test'}),
    setToken:value=>{token=value},
    get refreshes(){return refreshes},get sessions(){return sessions}
  };
}
const unauthorized=()=>Response.json({error:'Session expired.'},{status:401});
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done});return {promise,resolve}};

test('a stale access token refreshes once and replays the original authenticated request',async()=>{
  const calls=[];
  const auth=fixture(async(path,options)=>{
    calls.push({path,...options});
    return calls.length===1?unauthorized():Response.json({saved:true});
  });
  const controller=new AbortController();
  assert.deepEqual(await auth.request('/api/me/settings',{method:'PATCH',body:{mode:'reader'},signal:controller.signal}),{saved:true});
  assert.equal(auth.refreshes,1);assert.equal(calls.length,2);
  assert.equal(calls[0].headers.Authorization,'Bearer initial-token');
  assert.equal(calls[1].headers.Authorization,'Bearer refreshed-token');
  for(const call of calls){
    assert.equal(call.path,'/api/me/settings');assert.equal(call.method,'PATCH');assert.equal(call.body,'{"mode":"reader"}');
    assert.equal(call.signal,controller.signal);assert.equal(call.cache,'no-store');assert.equal(call.redirect,'error');
    assert.equal(call.headers['Content-Type'],'application/json');
  }
});

test('parallel account requests share one refresh and retry with the refreshed token',async()=>{
  const started=deferred(),release=deferred(),calls=[];
  const auth=fixture(async(path,options)=>{
    calls.push({path,token:options.headers.Authorization});
    return options.headers.Authorization==='Bearer initial-token'?unauthorized():Response.json({path});
  },{refresh:async({setToken})=>{
    started.resolve();await release.promise;setToken('refreshed-token');
    return {data:{session:ownedSession('refreshed-token')},error:null};
  }});
  const results=Promise.all(['/api/me/profile','/api/me/chats','/api/me/settings'].map(path=>auth.request(path)));
  await started.promise;
  // Allow each already pending 401 response to reach the shared refresh.
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(auth.refreshes,1);release.resolve();
  assert.equal((await results).length,3);assert.equal(auth.refreshes,1);
  assert.equal(calls.length,6);assert.equal(calls.filter(call=>call.token==='Bearer refreshed-token').length,3);
});

test('a late 401 reuses an access token that another request already rotated',async()=>{
  let sends=0;
  const auth=fixture(async(path,options)=>{
    sends++;
    if(sends===1){auth.setToken('other-request-token');return unauthorized()}
    assert.equal(options.headers.Authorization,'Bearer other-request-token');return Response.json({ok:true});
  });
  assert.deepEqual(await auth.request('/api/me/profile'),{ok:true});
  assert.equal(auth.refreshes,0);assert.equal(sends,2);
});

test('an account switch cannot replay an in-flight write against the newly signed-in account',async()=>{
  for(const switchedDuringRefresh of [false,true]){
    let current={access_token:'first-token',user:{id:'first-account'}},sends=0,refreshes=0;
    const replacement={access_token:'second-token',user:{id:'second-account'}};
    const request=createAccountRequester({origin:()=> 'https://site.test',getClient:async()=>({auth:{
      getSession:async()=>({data:{session:current},error:null}),
      refreshSession:async()=>{refreshes++;current=replacement;return {data:{session:current},error:null}}
    }}),fetcher:async()=>{sends++;if(!switchedDuringRefresh)current=replacement;return unauthorized()}});
    await assert.rejects(request('/api/me/profile',{method:'PATCH',body:{name:'Requested name'}}),{status:401});
    assert.equal(sends,1);assert.equal(refreshes,switchedDuringRefresh?1:0);
  }
});

test('an action bound to its confirming account cannot send after the initial session lookup changes owner',async()=>{
  const started=deferred(),release=deferred();let sends=0,refreshes=0;
  const request=createAccountRequester({origin:()=> 'https://site.test',getClient:async()=>({auth:{
    getSession:async()=>{started.resolve();return release.promise},
    refreshSession:async()=>{refreshes++;return {data:{session:ownedSession('unexpected-refresh')}}}
  }}),fetcher:async()=>{sends++;return Response.json({cleared:true})}});
  const pending=request('/api/me/chats',{method:'DELETE',body:{confirmation:'DELETE_ALL_CHATS'},expectedOwner:'first-account'});
  const rejected=assert.rejects(pending,{status:409,code:'account_owner_changed'});
  await started.promise;
  release.resolve({data:{session:{access_token:'second-token',user:{id:'second-account'}}},error:null});
  await rejected;assert.equal(sends,0);assert.equal(refreshes,0);
});

test('an expected owner rejects missing or invalid owner information before sending',async()=>{
  for(const session of [null,{access_token:'token'},{access_token:'token',user:{id:''}}]){
    const request=createAccountRequester({origin:()=> 'https://site.test',getClient:async()=>({auth:{
      getSession:async()=>({data:{session},error:null})
    }}),fetcher:async()=>assert.fail('An unverified owner must not send the confirmed action')});
    await assert.rejects(request('/api/me/chats',{method:'DELETE',expectedOwner:'fixture-user'}),{status:409,code:'account_owner_changed'});
  }
  for(const expectedOwner of ['',null,123]){
    const auth=fixture(async()=>assert.fail('An invalid expected owner must not send the confirmed action'));
    await assert.rejects(auth.request('/api/me/chats',{method:'DELETE',expectedOwner}),{status:409,code:'account_owner_changed'});
    assert.equal(auth.refreshes,0);
  }
});

test('expected-owner checks reject account changes on a 401 lookup or refresh without replaying',async()=>{
  for(const switchedDuringRefresh of [false,true]){
    let current={access_token:'first-token',user:{id:'first-account'}},sends=0,refreshes=0;
    const replacement={access_token:'second-token',user:{id:'second-account'}};
    const request=createAccountRequester({origin:()=> 'https://site.test',getClient:async()=>({auth:{
      getSession:async()=>({data:{session:current},error:null}),
      refreshSession:async()=>{refreshes++;current=replacement;return {data:{session:current},error:null}}
    }}),fetcher:async()=>{sends++;if(!switchedDuringRefresh)current=replacement;return unauthorized()}});
    await assert.rejects(request('/api/me/chats',{method:'DELETE',body:{confirmation:'DELETE_ALL_CHATS'},expectedOwner:'first-account'}),{status:409,code:'account_owner_changed'});
    assert.equal(sends,1);assert.equal(refreshes,switchedDuringRefresh?1:0);
  }
});

test('a confirmed action retains its owner while refreshing and sends only its original request data',async()=>{
  const calls=[];
  const auth=fixture(async(path,options)=>{
    calls.push({path,...options});
    return calls.length===1?unauthorized():Response.json({cleared:true});
  });
  assert.deepEqual(await auth.request('/api/me/chats',{method:'DELETE',body:{confirmation:'DELETE_ALL_CHATS'},expectedOwner:'fixture-user'}),{cleared:true});
  assert.equal(auth.refreshes,1);assert.equal(calls.length,2);
  assert.equal(calls[0].headers.Authorization,'Bearer initial-token');
  assert.equal(calls[1].headers.Authorization,'Bearer refreshed-token');
  for(const call of calls){
    assert.equal(call.path,'/api/me/chats');assert.equal(call.method,'DELETE');
    assert.equal(call.body,'{"confirmation":"DELETE_ALL_CHATS"}');assert.equal('expectedOwner' in call,false);
  }
});

test('an unknown original session owner cannot refresh or replay a write after a 401',async()=>{
  for(const owner of [undefined,null,'',123]){
    let current={access_token:'unknown-owner-token',...(owner===undefined?{}:{user:{id:owner}})},sends=0,refreshes=0;
    const request=createAccountRequester({origin:()=> 'https://site.test',getClient:async()=>({auth:{
      getSession:async()=>({data:{session:current},error:null}),
      refreshSession:async()=>{refreshes++;return {data:{session:current},error:null}}
    }}),fetcher:async()=>{sends++;current=ownedSession('known-owner-token');return unauthorized()}});
    await assert.rejects(request('/api/me/profile',{method:'PATCH',body:{name:'Requested name'}}),{status:401});
    assert.equal(sends,1);assert.equal(refreshes,0);
  }
});

test('a repeated 401 is bounded and retains its status for callers',async()=>{
  let sends=0;
  const auth=fixture(async()=>{sends++;return unauthorized()});
  await assert.rejects(auth.request('/api/me/chats'),{message:'Session expired.',status:401});
  assert.equal(auth.refreshes,1);assert.equal(sends,2);
});

test('permission failures, server failures and network errors do not refresh or retry',async()=>{
  for(const status of [403,429,500,503]){
    let sends=0;
    const auth=fixture(async()=>{sends++;return Response.json({error:'Request denied.'},{status})});
    await assert.rejects(auth.request('/api/me/profile'),{message:'Request denied.',status});
    assert.equal(auth.refreshes,0);assert.equal(sends,1);
  }
  const networkError=new TypeError('Network unavailable');let sends=0;
  const auth=fixture(async()=>{sends++;throw networkError});
  await assert.rejects(auth.request('/api/me/profile'),error=>error===networkError);
  assert.equal(auth.refreshes,0);assert.equal(sends,1);
});

test('a failed refresh remains retryable without manually clearing a stored session',async()=>{
  const refreshError=Object.assign(new Error('Temporary refresh failure'),{status:503});let sends=0,attempts=0;
  const auth=fixture(async()=>{sends++;return sends<3?unauthorized():Response.json({ok:true})},{refresh:async({setToken})=>{
    if(++attempts===1)return {data:{session:null},error:refreshError};
    setToken('recovered-token');return {data:{session:ownedSession('recovered-token')},error:null};
  }});
  await assert.rejects(auth.request('/api/me/chats'),error=>error===refreshError);
  assert.deepEqual(await auth.request('/api/me/chats'),{ok:true});
  assert.equal(auth.refreshes,2);assert.equal(sends,3);
});

test('missing or signed-out sessions never trigger a refresh or send a bearer request',async()=>{
  const absent=fixture(async()=>assert.fail('A missing session must not send a request'),{initial:null});
  await assert.rejects(absent.request('/api/me/profile'),{status:401});assert.equal(absent.refreshes,0);
  let sends=0;
  const signedOut=fixture(async()=>{sends++;signedOut.setToken(null);return unauthorized()});
  await assert.rejects(signedOut.request('/api/me/profile'),{status:401});
  assert.equal(signedOut.refreshes,0);assert.equal(sends,1);
});

test('abort before a request or after its first response prevents refresh and retry',async()=>{
  const before=new AbortController();before.abort();
  const absent=fixture(async()=>assert.fail('An aborted request must not be sent'));
  await assert.rejects(absent.request('/api/me/profile',{signal:before.signal}),{name:'AbortError'});
  assert.equal(absent.sessions,0);assert.equal(absent.refreshes,0);
  const during=new AbortController();let sends=0;
  const auth=fixture(async()=>{sends++;during.abort();return unauthorized()});
  await assert.rejects(auth.request('/api/me/profile',{signal:during.signal}),{name:'AbortError'});
  assert.equal(auth.refreshes,0);assert.equal(sends,1);
});

test('aborting one caller during a shared refresh prevents its retry without cancelling other callers',async()=>{
  const started=deferred(),release=deferred(),calls=[];
  const auth=fixture(async(path,options)=>{
    calls.push(path);return options.headers.Authorization==='Bearer initial-token'?unauthorized():Response.json({ok:true});
  },{refresh:async({setToken})=>{
    started.resolve();await release.promise;setToken('refreshed-token');
    return {data:{session:ownedSession('refreshed-token')},error:null};
  }});
  const controller=new AbortController();
  const cancelled=assert.rejects(auth.request('/api/me/profile',{signal:controller.signal}),{name:'AbortError'});
  const surviving=auth.request('/api/me/chats');
  await started.promise;await new Promise(resolve=>setImmediate(resolve));controller.abort();
  await cancelled;release.resolve();assert.deepEqual(await surviving,{ok:true});
  assert.equal(auth.refreshes,1);assert.equal(calls.filter(path=>path==='/api/me/profile').length,1);
  assert.equal(calls.filter(path=>path==='/api/me/chats').length,2);
});

test('204 responses and endpoint restrictions retain their existing behavior',async()=>{
  const auth=fixture(async()=>new Response(null,{status:204}));
  assert.equal(await auth.request('/api/me/favourites'),null);
  for(const path of ['https://other.test/api/me/profile','//other.test/api/me/profile','/api/ai/answer','/account.html'])
    await assert.rejects(auth.request(path),{message:'Invalid account endpoint.'});
  assert.equal(auth.refreshes,0);assert.equal(auth.sessions,1);
});
