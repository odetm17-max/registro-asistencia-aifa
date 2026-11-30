/* Aplica el tema antes del primer render para evitar destellos (FOUC).
   Archivo externo (no inline) para permitir una CSP con script-src 'self'. */
(function () {
  var theme = 'light';
  try {
    var stored = localStorage.getItem('cargo_admin_theme');
    if (stored === 'light' || stored === 'dark') {
      theme = stored;
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      theme = 'dark';
    }
  } catch (e) {}
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.colorScheme = theme;
})();
