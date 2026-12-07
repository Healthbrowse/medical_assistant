const endedSessionCodes=new Set([
 'session_expired','session_not_found','refresh_token_not_found','refresh_token_already_used'
]);
const endedSession=error=>endedSessionCodes.has(error?.code)||error?.name==='AuthSessionMissingError';

// The auth SDK refreshes expired access tokens while resolving the saved session.
// A failed connection or blocked storage must not turn that attempt into a logout.
export async function restoreDeskSession(getClient,isRecovery=()=>false){
 try{
  const client=await getClient();
  const result=await client.auth.getSession();
  const session=result?.data?.session;
  const tokenCurrent=session?.expires_at==null||
   (Number.isFinite(session.expires_at)&&session.expires_at*1000>Date.now());
  if(session?.user?.id&&tokenCurrent){
   // A refresh warning can accompany a still usable session. Keep that session.
   if(isRecovery())return {state:'signed-out'};
   return {state:'ready',client,session};
  }
  if(result?.error)throw result.error;
  if(session===null)return {state:'signed-out'};
  return {state:'retry'};
 }catch(error){
  return {state:endedSession(error)?'signed-out':'retry'};
 }
}
