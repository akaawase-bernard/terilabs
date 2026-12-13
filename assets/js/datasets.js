// Search and topic filter for the open datasets catalogue on /metocean/
(function () {
  var root = document.querySelector('[data-ds]');
  if (!root) return;
  var q = root.querySelector('[data-ds-q]'), cat = '';
  var groups = root.querySelectorAll('[data-ds-group]');
  var count = root.querySelector('[data-ds-count]'), empty = root.querySelector('[data-ds-empty]');
  function run() {
    var terms = q.value.toLowerCase().split(/\s+/).filter(Boolean), shown = 0;
    groups.forEach(function (g) {
      var inCat = !cat || g.dataset.dsGroup === cat, n = 0;
      g.querySelectorAll('[data-ds-row]').forEach(function (r) {
        var t = (g.querySelector('h3').textContent + ' ' + r.textContent).toLowerCase();
        var ok = inCat && terms.every(function (w) { return t.indexOf(w) > -1; });
        r.hidden = !ok; if (ok) n++;
      });
      g.hidden = n === 0; shown += n;
    });
    count.textContent = shown + (shown === 1 ? ' dataset' : ' datasets');
    empty.hidden = shown > 0;
  }
  q.addEventListener('input', run);
  root.querySelectorAll('[data-ds-cat]').forEach(function (b) {
    b.addEventListener('click', function () {
      cat = b.dataset.dsCat;
      root.querySelectorAll('[data-ds-cat]').forEach(function (x) { x.classList.toggle('is-on', x === b); });
      run();
    });
  });
})();
