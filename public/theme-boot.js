/* Runs before paint so the lock screen does not flash the wrong paper. */
(function () {
  var choice = 'light';
  try {
    var stored = localStorage.getItem('hibi-theme');
    if (stored === 'light' || stored === 'dark' || stored === 'icons') choice = stored;
  } catch (e) {}
  document.documentElement.setAttribute('data-theme', choice);
  var dark = choice === 'dark';
  var paper = dark ? '#1A1815' : '#F3EFE6';
  var ink = dark ? '#E9E2D4' : '#24211C';
  document.documentElement.style.background = paper;
  document.documentElement.style.color = ink;
  document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) {
    meta.setAttribute('content', paper);
  });
})();
