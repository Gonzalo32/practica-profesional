// Aplica el tema claro u oscuro antes de que se dibuje la página (el guardado o el del sistema)
(function () {
  var saved = null;
  try { saved = localStorage.getItem('cleanstock_theme'); } catch (e) {}
  var prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
  document.documentElement.setAttribute('data-theme', saved || (prefersLight ? 'light' : 'dark'));
})();
