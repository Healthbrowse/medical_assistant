export const authStartupTimeoutError = () => Object.assign(
  new Error('Connecting to your account is taking longer than expected. Try again.'),
  {name: 'AuthStartupTimeoutError', code: 'auth_startup_timeout'}
);

// A UI deadline is not cancellation. The caller keeps the underlying operation
// until it settles, so another wait cannot replay an OAuth exchange or refresh.
export function waitForAuth(operation, {timeoutMs = 10000, setTimer = setTimeout, clearTimer = clearTimeout} = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimer(() => reject(authStartupTimeoutError()), timeoutMs);
    Promise.resolve(operation).then(
      value => { clearTimer(timer); resolve(value); },
      error => { clearTimer(timer); reject(error); }
    );
  });
}
