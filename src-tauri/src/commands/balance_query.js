(function () {
  // Recheck in the destination document, including delayed attempts. Native
  // navigation checks alone do not cover a navigation racing an eval call.
  const allowed = () => window.top === window.self &&
    location.origin === __ORIGIN__ && location.pathname === __PATH__;
  if (!allowed()) return;
  let attempt = 0;
  const fill = () => {
    if (!allowed()) return;
    const inputs = Array.from(document.querySelectorAll('input')).filter(input => {
      if (input.disabled || input.readOnly || !input.getClientRects().length) return false;
      if (!['text', 'password', 'search'].includes(input.type)) return false;
      // Never fill an arbitrary username/search field or choose among ambiguous fields.
      const description = [input.name, input.id, input.placeholder, input.getAttribute('aria-label')].join(' ');
      return /api[\s_-]*key|access[\s_-]*token|密钥|令牌/i.test(description);
    });
    if (inputs.length === 1) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(inputs[0], __KEY__);
      inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
      inputs[0].dispatchEvent(new Event('change', { bubbles: true }));
      // Submission is an explicit user action; never click a guessed button.
      return;
    }
    if (inputs.length === 0 && ++attempt < 20) setTimeout(fill, 200);
  };
  fill();
})();
