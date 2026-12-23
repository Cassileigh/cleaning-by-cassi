// Shows the security check on the sign-in page and holds the button until it passes.
(() => {
  const button = document.querySelector('#sign-in-send');
  const status = document.querySelector('#sign-in-status');
  if (!button || !status) return;
  const ready = (passed, message = '') => {
    button.disabled = !passed;
    status.textContent = message;
  };
  const widget = window.createSiteTurnstile('#sign-in-turnstile', (next) => ({
    action: 'account',
    size: next.getBoundingClientRect().width < 300 ? 'compact' : 'flexible',
    'response-field-name': 'cf-turnstile-response',
    callback: () => ready(true),
    'expired-callback': () =>
      ready(false, 'The security check expired. Please complete it again.'),
    'error-callback': () =>
      ready(
        false,
        'The security check could not load. Please refresh the page and try again.',
      ),
  }));
  ready(false);
  window.cleaningByCassiTurnstileLoad = widget.render;
  widget.render();
})();
