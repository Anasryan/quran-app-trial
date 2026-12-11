/* Landscape page flow: at the bottom of a mushaf page, keep scrolling down and the next page opens.
   Portrait and the arrows are untouched. */
(function () {
  var COOL = 1200;
  var last = 0, armed = false, armedAt = 0;

  function ar2n(s) {
    return String(s || '').replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); });
  }
  function isReader() { return /^#\/(readpage|read)\//.test(location.hash); }
  function landscape() { return window.innerWidth > window.innerHeight; }
  function curPage() {
    var m = location.hash.match(/^#\/readpage\/(\d+)/);
    if (m) return +m[1];
    var n = document.querySelector('.scrub .sc-num');
    if (!n) return 0;
    var t = ar2n(n.textContent).match(/(\d+)\s*من\s*(\d+)/);
    return t ? +t[1] : 0;
  }
  function total() {
    var n = document.querySelector('.scrub .sc-num');
    if (!n) return 0;
    var t = ar2n(n.textContent).match(/(\d+)\s*من\s*(\d+)/);
    return t ? +t[2] : 0;
  }
  function atBottom() {
    var d = document.documentElement;
    return window.scrollY + window.innerHeight >= d.scrollHeight - 3;
  }
  function scrollable() { return document.documentElement.scrollHeight - window.innerHeight > 40; }

  window.addEventListener('scroll', function () {
    if (!isReader() || !landscape()) { armed = false; return; }
    if (!scrollable()) { armed = false; return; }
    if (atBottom()) {
      if (!armed) { armed = true; armedAt = Date.now(); }
    } else if (window.scrollY + window.innerHeight < document.documentElement.scrollHeight - 120) {
      armed = false;
    }
  }, { passive: true });

  window.addEventListener('wheel', function (e) {
    if (e.deltaY <= 0 || !isReader() || !landscape() || !scrollable() || !atBottom()) return;
    go();
  }, { passive: true });

  var ty = 0;
  window.addEventListener('touchstart', function (e) { ty = e.touches[0].clientY; }, { passive: true });
  window.addEventListener('touchend', function (e) {
    var end = (e.changedTouches[0] || {}).clientY || 0;
    var up = ty - end;                       // finger moved up = scrolling down
    if (up < 30) return;
    if (!isReader() || !landscape() || !scrollable() || !atBottom()) return;
    go();
  }, { passive: true });

  function go() {
    var now = Date.now();
    if (now - last < COOL) return;
    if (!armed || now - armedAt > 8000) { armed = true; armedAt = now; return; } // first nudge only arms it
    var n = curPage(), t = total();
    if (!n || (t && n >= t)) return;
    last = now; armed = false;
    location.hash = '#/readpage/' + (n + 1);
    window.scrollTo(0, 0);
    setTimeout(function () { window.scrollTo(0, 0); }, 90);
  }
})();
