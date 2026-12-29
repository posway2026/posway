// (2026-12-30) Qo'llanma sahifalarini jonlantiradi: 2.html, 3.html ... shu faylni ishlatadi.
(function () {
  var Q = window.SAHNA, W = Q.w, H = Q.h, S = Q.s, papka = Q.papka + '/';
  // cam: [x, y, eni] — ekranning qaysi joyi ko'rinadi. tap: [x, y] — barmoq qayerda.
  var $ = function (id) { return document.getElementById(id); };
  var oyna = $('oyna'), kadr = $('kadr'), nuqta = $('nuqta'), i = 0, soat = null, bosish = null, yuradi = true, rasm = {};
  kadr.style.width = W + 'px'; kadr.style.height = H + 'px';
  S.map(function (s) { return s.img; }).filter(function (n, k, a) { return a.indexOf(n) === k; }).forEach(function (n) {
    var e = new Image(); e.alt = ''; e.style.width = W + 'px'; e.style.height = H + 'px'; e.src = papka + n + '.webp'; kadr.appendChild(e); rasm[n] = e;
  });
  function joyla(s) {
    var o = oyna.clientWidth, k = o / s.cam[2];
    var y = Math.max(0, Math.min(s.cam[1], H - o / k));
    if (o / k > H) y = -(o / k - H) / 2;
    kadr.style.transform = 'translate(' + (-s.cam[0] * k) + 'px,' + (-y * k) + 'px) scale(' + k + ')';
    if (s.tap) { nuqta.style.left = (s.tap[0] - s.cam[0]) * k + 'px'; nuqta.style.top = (s.tap[1] - y) * k + 'px'; }
    nuqta.classList.toggle('bor', !!s.tap);
  }
  function och(n) {
    clearTimeout(soat); clearTimeout(bosish);
    i = n; var s = S[i], j = i, h = s.h, m = s.m;
    while (!h || !m) { if (!m && S[j].m) m = S[j].m; if (!h && S[j].h) h = S[j].h; j--; }
    Object.keys(rasm).forEach(function (k) { rasm[k].classList.toggle('bor', k === s.img); });
    joyla(s);
    $('printer').classList.toggle('bor', !!s.printer);
    $('raqam').textContent = s.q; $('sarlavha').textContent = h; $('matn').textContent = m;
    document.querySelectorAll('nav button').forEach(function (b) { b.setAttribute('aria-current', String(Number(b.dataset.q) === s.q)); });
    nuqta.classList.remove('bos');
    if (s.bos) bosish = setTimeout(function () { nuqta.classList.add('bos'); }, s.t - 900);
    if (yuradi) soat = setTimeout(function () { if (i + 1 < S.length) och(i + 1); else { yuradi = false; belgi(); } }, s.t);
  }
  function belgi() { $('yana').textContent = yuradi ? "⏸ To'xtatish" : i === S.length - 1 ? "🔄 Qaytadan ko'rish" : '▶ Davom etish'; }
  $('yana').onclick = function () {
    yuradi = !yuradi;
    if (yuradi) och(i === S.length - 1 ? 0 : i); else { clearTimeout(soat); clearTimeout(bosish); }
    belgi();
  };
  document.querySelectorAll('nav button').forEach(function (b) {
    b.onclick = function () { yuradi = true; och(S.findIndex(function (s) { return s.q === Number(b.dataset.q); })); belgi(); };
  });
  addEventListener('resize', function () { joyla(S[i]); });
  var kut = Object.keys(rasm).map(function (k) { return rasm[k].decode ? rasm[k].decode().catch(function () {}) : null; });
  Promise.race([Promise.all(kut), new Promise(function (r) { setTimeout(r, 6000); })]).then(function () { och(0); });
})();
