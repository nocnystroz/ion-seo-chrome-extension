/*
 * Ion SEO — start nagrywania na document_start. Ten plik jest WYŁĄCZNIE w
 * rejestracji background/recorder.js („Przeładuj z nagrywaniem”), nigdy w
 * CONTENT_FILES — dzięki temu zwykłe wstrzyknięcie nie startuje nagrania.
 */
(function () {
  if (window.IonSEO && window.IonSEO.NetRec) window.IonSEO.NetRec.boot();
})();
