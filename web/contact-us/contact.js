(function () {
  var form = document.getElementById("contact"), status = document.getElementById("c-status");
  if (!form) return;
  var btn = form.querySelector("button[type=submit]");
  var ID = document.documentElement.lang === "id";
  // Messages the page shows itself. The /api/contact errors arrive in English; for the Indonesian
  // page the known ones are mapped below and anything else is shown as sent.
  var T = ID ? {
    email: "Masukkan alamat email yang valid.",
    subject: "Masukkan subjek.",
    message: "Tulis pesan minimal 10 karakter.",
    sending: "Mengirim…",
    wrong: "Terjadi kesalahan.",
    thanks: "Terima kasih. Permintaan Anda sudah kami terima dan kami akan membalas ke email yang Anda berikan.",
    network: "Tidak dapat menghubungi server. Coba lagi sesaat lagi."
  } : {
    email: "Please enter a valid email address.",
    subject: "Please enter a subject.",
    message: "Please write a message of at least 10 characters.",
    sending: "Sending…",
    wrong: "Something went wrong.",
    thanks: "Thank you. We have received your request and will reply to the email you gave.",
    network: "Could not reach the server. Please try again in a moment."
  };
  var SERVER_ID = {
    "The contact form is not configured yet.": "Formulir kontak belum dikonfigurasi.",
    "Could not read the form.": "Formulir tidak dapat dibaca.",
    "Please enter a valid email address.": "Masukkan alamat email yang valid.",
    "Please enter a subject.": "Masukkan subjek.",
    "Please write a message of at least 10 characters.": "Tulis pesan minimal 10 karakter.",
    "Please complete the human check.": "Selesaikan pemeriksaan manusia terlebih dahulu.",
    "The human check failed. Please try again.": "Pemeriksaan manusia gagal. Silakan coba lagi.",
    "The message could not be sent. Please try again in a moment.": "Pesan tidak dapat dikirim. Coba lagi sesaat lagi."
  };
  function serverText(msg) {
    if (!ID || !msg) return msg;
    if (SERVER_ID[msg]) return SERVER_ID[msg];
    var m = /^Too many messages from your connection\. Please wait (\d+) minutes? and try again\.$/.exec(msg);
    return m ? "Terlalu banyak pesan dari koneksi Anda. Tunggu " + m[1] + " menit lalu coba lagi." : msg;
  }
  function say(msg, bad) { status.textContent = msg; status.className = "cstatus " + (bad ? "bad" : "ok"); }

  // A brief from the Services page scoping questions (/product/intake.js), handed over in this tab's
  // sessionStorage. It only fills empty fields; the visitor checks it and sends it here as usual.
  var BRIEF = "kl-brief";
  (function prefill() {
    var b = null;
    try { b = JSON.parse(sessionStorage.getItem(BRIEF) || "null"); } catch { return; }
    if (!b || !b.message || Date.now() - (b.t || 0) > 6 * 3600 * 1000) return;
    var subj = form.elements.subject, msg = form.elements.message;
    if (!subj.value) subj.value = b.subject || "";
    if (!msg.value) msg.value = b.message;
    var note = document.createElement("p");
    note.className = "cbrief";
    note.appendChild(document.createTextNode(ID
      ? "Kami mengisi subjek dan pesan dari jawaban Anda di halaman Layanan. Periksa dan ubah bila perlu, lalu tambahkan email Anda. "
      : "We filled in the subject and message from your answers on the Services page. Check and edit them, then add your email. "));
    var back = document.createElement("a");
    back.href = ID ? "/id/product/#h-scope" : "/en/product/#h-scope";
    back.textContent = ID ? "Ubah jawaban Anda" : "Edit your answers";
    note.appendChild(back);
    form.insertBefore(note, form.firstChild);
    // Grow the message box to the brief so it can be read without scrolling inside it.
    requestAnimationFrame(function () { msg.style.height = (msg.scrollHeight + 4) + "px"; });
  })();
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var d = new FormData(form), body = {};
    d.forEach(function (v, k) { body[k] = v; });
    if (!body.email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.email)) { say(T.email, true); return; }
    if (!body.subject.trim()) { say(T.subject, true); return; }
    if (body.message.trim().length < 10) { say(T.message, true); return; }
    btn.disabled = true; say(T.sending, false);
    fetch("/api/contact", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: T.wrong }; }); })
      .then(function (j) {
        if (j.ok) {
          form.reset(); say(T.thanks, false);
          try { sessionStorage.removeItem(BRIEF); sessionStorage.removeItem("kl-intake"); } catch {}
          // GA4's recommended lead event. No form content is sent; dropped unless the visitor accepted analytics.
          if (window.klimatikalTrack) window.klimatikalTrack("generate_lead", { form: "consultation", language: ID ? "id" : "en" });
        }
        else { say(serverText(j.error) || T.wrong, true); if (window.turnstile) try { window.turnstile.reset(); } catch {} }
      })
      .catch(function () { say(T.network, true); })
      .then(function () { btn.disabled = false; });
  });
})();
