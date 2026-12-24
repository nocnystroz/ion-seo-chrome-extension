/*
 * Ion SEO — v1.5.0 (U-22, D-177): długie operacje panelu z żywym licznikiem
 * czasu i przyciskiem „Anuluj”.
 *
 * P.longOp(statusEl, opts) wstawia za elementem statusu mały pasek:
 * „⏱ 4 s” (role=timer — czytnik ekranu nie odczytuje każdej sekundy) oraz
 * „Anuluj”, widoczny od opts.cancelAfterMs (domyślnie 3 s; 0 = od razu).
 * Anulowanie: operacja sprawdza op.cancelled między krokami i kończy się bez
 * kolejnych żądań. v1.6.1 (WK-02): żądanie w toku też jest przerywane —
 * op.signal (AbortSignal) dla żądań z panelu, FETCH_ABORT z identyfikatorem
 * żądania dla content scriptu — a P.opSend() zwraca null od razu po „Anuluj”,
 * więc interfejs nie czeka na wiszący serwer.
 */
(function () {
  const P = window.IonPanel;
  const { t } = P;

  P.LONG_OP_CANCEL_MS = 3000;

  P.longOp = function longOp(statusEl, opts = {}) {
    const startedAt = Date.now();
    const cancelAfter = opts.cancelAfterMs === undefined ? P.LONG_OP_CANCEL_MS : opts.cancelAfterMs;
    const ctl = new AbortController();
    let wake;
    const op = { cancelled: false, startedAt, onCancel: null, box: null, signal: ctl.signal, whenCancelled: new Promise((r) => (wake = r)) };
    const fire = () => {
      ctl.abort();
      wake();
      if (typeof op.onCancel === 'function') op.onCancel();
    };
    const secs = () => Math.floor((Date.now() - startedAt) / 1000);
    op.secs = secs;
    if (!statusEl || !statusEl.parentNode) {
      op.cancel = () => {
        if (op.cancelled) return;
        op.cancelled = true;
        fire();
      };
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
      fire();
    };
    op.done = () => {
      clearInterval(iv);
      box.remove();
    };
    return op;
  };

  let reqSeq = 0;
  // Wysyła wiadomość do karty tak, żeby „Anuluj” działało od razu: wynik = null po anulowaniu (żądanie w karcie
  // dostaje FETCH_ABORT i kończy się samo). Bez `op` — zwykłe sendToTab.
  P.opSend = function opSend(op, message, frameId) {
    if (!op || !op.whenCancelled) return P.sendToTab(message, frameId);
    const reqId = `${Date.now().toString(36)}-${++reqSeq}`;
    const msg = Object.assign({ reqId }, message);
    const gone = op.whenCancelled.then(() => {
      P.sendToTab({ type: P.MSG.FETCH_ABORT, reqId }, frameId).catch(() => {});
      return null;
    });
    return Promise.race([P.sendToTab(msg, frameId), gone]);
  };
})();
