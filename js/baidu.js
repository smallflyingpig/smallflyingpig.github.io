(() => {
  'use strict';

  // Keep previews, forks and repeated script tags out of this site's reports.
  if (location.hostname !== 'smallflyingpig.github.io') return;
  const src = 'https://hm.baidu.com/hm.js?49f12a1760638e5481bdf872e08504b8';
  if (document.querySelector('script[src="' + src + '"]')) return;
  window._hmt = window._hmt || [];
  const sdk = document.createElement('script');
  sdk.async = true;
  sdk.src = src;

  // hm.js registers unload before processing _hmt. On browsers that prohibit
  // unload, translate only this script's exit handler, without changing policy.
  const policy = document.permissionsPolicy || document.featurePolicy;
  if (policy?.features?.().includes('unload') && !policy.allowsFeature('unload') &&
      !Object.prototype.hasOwnProperty.call(window, 'addEventListener')) {
    const add = window.addEventListener;
    function register(type, listener, options) {
      if (this === window && document.currentScript === sdk &&
          type === 'unload' && typeof listener === 'function') {
        return add.call(window, 'pagehide', event => {
          // A page saved in the back/forward cache may resume the same visit.
          if (!event.persisted) listener.call(window, event);
        }, options);
      }
      return Reflect.apply(add, this, arguments);
    }

    function restore() {
      clearTimeout(timeout);
      if (window.addEventListener === register) delete window.addEventListener;
    }
    const timeout = setTimeout(restore, 10000);
    sdk.onload = sdk.onerror = restore;
    window.addEventListener = register;
  }

  document.head.append(sdk);
})();
