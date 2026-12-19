// Phones: the forecast-model switch sits inside the time box (the CSS in index.html styles it there),
// so the time box can span the page. On wider screens it goes back to its own box beside the time box.
(function () {
  const mq = matchMedia("(max-width: 720px)"), mb = document.getElementById("modelbox"), t = document.getElementById("time");
  const place = () => { if (mq.matches) t.insertBefore(mb, document.getElementById("track")); else document.body.insertBefore(mb, t); };
  mq.addEventListener("change", place); place();
})();
