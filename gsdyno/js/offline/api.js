/* GSDyno - offline client API layer.
 * Same interface the screens use (GSDyno.Remote.*) but every call runs the local handlers in handlers.js.
 * No license, no run counting. Arguments/results go through a JSON round trip like the old Worker. */
(function (root) {
  'use strict';
  const GSDyno = (root.GSDyno = root.GSDyno || {});
  class RemoteError extends Error { constructor(code, message, status) { super(message || code); this.code = code; this.status = status || 0; } }
  const { HANDLERS, HttpError } = GSDyno.OfflineHandlers;
  const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

  let pending = 0;
  function busy(d) { pending = Math.max(0, pending + d); if (root.document && root.document.body) root.document.body.classList.toggle('is-busy', pending > 0); }

  function call(name, payload) {
    busy(1);
    return new Promise((resolve, reject) => {
      setTimeout(() => { // lets the screen repaint before the calculation blocks the page
        try {
          const out = HANDLERS[name](clone(payload || {}));
          resolve(out === undefined ? null : clone(out));
        } catch (e) {
          if (e instanceof HttpError) reject(new RemoteError(e.code, e.message, e.status));
          else reject(new RemoteError('server_error', 'Calculation failed. Check your inputs.', 500));
        } finally { busy(-1); }
      }, 0);
    });
  }

  GSDyno.Remote = {
    RemoteError,
    start: (cb) => { try { cb(); } catch (e) { if (root.alert) root.alert(e.message); } },
    signOut: () => {}, openLicense: () => {}, activate: () => Promise.resolve('offline'),
    catalog: () => call('catalog', {}),
    diagnose: (well) => call('diagnose', { well }),
    gearbox: (payload) => call('gearbox', payload),
    cwMove: (payload) => call('cwmove', payload),
    quickCbe: (payload) => call('quickcbe', payload),
  };
})(window);
