import {completeAuthCallback} from './account-flows.js';
import {authStorageKey} from './session-storage.js';

const missingSessionCodes = new Set(['session_not_found', 'session_expired', 'refresh_token_not_found', 'refresh_token_already_used']);

// One-time callback processing is separate from retryable session restoration.
// A successful PKCE code must not be exchanged twice after a later network error.
export function createAccountRestorer({getClient, entry, storage, cleanCallback = () => {}}) {
  const url = new URL(entry.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  let callbackPending = url.searchParams.has('code') || url.searchParams.has('error') || fragment.has('error');
  let callbackCleaned = false;
  let emailChanged = false;
  let pending;

  async function restore() {
    const client = await getClient();
    if (callbackPending) {
      if (!callbackCleaned) { cleanCallback(); callbackCleaned = true; }
      const flowId = url.searchParams.get('sb_flow_id');
      const verifierKey = authStorageKey + (flowId ? '-flow-' + flowId : '') + '-code-verifier';
      const recoveryCallback = url.searchParams.has('code') && (url.searchParams.get('flow') === 'recovery' || /\/recovery"?$/.test(storage.getItem(verifierKey) || ''));
      if (recoveryCallback) storage.setItem('hb-account-recovery', '1');
      let callback;
      try {
        callback = await completeAuthCallback(client.auth, url);
      } catch (error) {
        callbackPending = false;
        if (recoveryCallback) storage.removeItem('hb-account-recovery');
        // The SDK consumes its PKCE verifier even when exchange fails. Present
        // the sign-in methods again instead of replaying an unusable code.
        return {client, session: null, recovering: false, callbackError: error};
      }
      callbackPending = false;
      if (callback && storage.getItem('hb-email-change')) {
        storage.removeItem('hb-email-change');
        emailChanged = true;
      }
      if (callback?.recovering) storage.setItem('hb-account-recovery', '1');
    }
    const result = await client.auth.getSession();
    let session = result.data?.session;
    const tokenCurrent = session?.expires_at == null || (Number.isFinite(session.expires_at) && session.expires_at * 1000 > Date.now());
    if (!session?.user?.id || !tokenCurrent) {
      if (result.error && (missingSessionCodes.has(result.error.code) || result.error.name === 'AuthSessionMissingError')) session = null;
      else if (result.error) throw result.error;
      else if (session !== null) throw new Error('Could not restore your session. Please try again.');
    }
    if (session === null) storage.removeItem('hb-account-recovery');
    return {client, session, recovering: Boolean(session) && storage.getItem('hb-account-recovery') === '1', emailChanged};
  }
  return () => {
    if (!pending) pending = restore().finally(() => { pending = null; });
    return pending;
  };
}
