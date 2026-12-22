/*
 * Ion SEO — v1.5.0 (U-22, D-177): długie operacje panelu z żywym licznikiem
 * czasu i przyciskiem „Anuluj”.
 *
 * P.longOp(statusEl, opts) wstawia za elementem statusu mały pasek:
 * „⏱ 4 s” (role=timer — czytnik ekranu nie odczytuje każdej sekundy) oraz
 * „Anuluj”, widoczny od opts.cancelAfterMs (domyślnie 3 s; 0 = od razu).
 * Anulowanie jest kooperacyjne: operacja sprawdza op.cancelled między krokami
 * i kończy się bez kolejnych żądań. Żądanie, które już wyszło (np. pobranie
 * strony przez content script), kończy się w tle w swoich limitach rozmiaru,
 * a jego wynik jest pomijany.
 */
(function () {
  const P = window.IonPanel;
  const { t } = P;

  P.LONG_OP_CANCEL_MS = 3000;

  P.longOp = function longOp(statusEl, opts = {}) {
    const startedAt = Date.now();
    const cancelAfter = opts.cancelAfterMs === undefined ? P.LONG_OP_CANCEL_MS : opts.cancelAfterMs;
    const op = { cancelled: false, startedAt, onCancel: null, box: null };
    const secs = () => Math.floor((Date.now() - startedAt) / 1000);
    op.secs = secs;
    if (!statusEl || !statusEl.parentNode) {
      op.cancel = () => (op.cancelled = true);
      op.done = () => {};
      return op;
    }
    const box = P.el('div', 'ion-op');
    box.dataset.op = opts.name || '';
    const timer = P.el('span', 'ion-op-timer', '');
    timer.setAttribute('role', 'timer');
    const btn = P.el('button', 'ion-btn secondary ion-btn-small ion-op-cancel', t('btnCancelOp'));
    P.tip(btn, 'tipCancelOp');
    btn.type = 'button';
    P.show(btn, cancelAfter === 0);
    btn.addEventListener('click', () => op.cancel());
    box.append(timer, btn);
    statusEl.parentNode.insertBefore(box, statusEl.nextSibling);
    op.box = box;
    const tick = () => {
      const s = secs();
      timer.textContent = s >= 1 ? t('opElapsed', s) : '';
      if (!op.cancelled && Date.now() - startedAt >= cancelAfter) P.show(btn, true);
    };
    const iv = setInterval(tick, 250);
    op.cancel = () => {
      if (op.cancelled) return;
      op.cancelled = true;
      btn.disabled = true;
      btn.textContent = t('opCancelling');
      if (typeof op.onCancel === 'function') op.onCancel();
    };
    op.done = () => {
      clearInterval(iv);
      box.remove();
    };
    return op;
  };
})();
