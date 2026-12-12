/* SHBN Own Use Log -> SAP "Select Products for Transfer" push (bookmarklet source).
   Works through each ticked record: opens Modify Product List if needed, matches Product ID + unit, ticks, presses Select, repeats. */
(function () {
  var API = 'https://shbn-own-use-log-v2.vercel.app/api/pending-entries';
  var KEY_NAME = 'shbn-ownuse-push-key';
  var PANEL_ID = 'ou-push-panel';

  var old = document.getElementById(PANEL_ID);
  if (old) old.remove();

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function norm(s) { return String(s == null ? '' : s).trim().replace(/^0+/, ''); }

  // ---------- SAP dialog helpers ----------
  function docs() {
    var list = [document];
    Array.prototype.forEach.call(document.querySelectorAll('iframe'), function (f) {
      try { if (f.contentDocument) list.push(f.contentDocument); } catch (e) {}
    });
    return list;
  }
  function visible(el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
  function getDlg() {
    var found = null;
    docs().forEach(function (d) {
      Array.prototype.forEach.call(d.querySelectorAll('.sapMDialog'), function (el) {
        if (!found && visible(el) && el.querySelector('input.sapMSFI, input[type=search]')) found = el;
      });
    });
    return found;
  }
  function realClick(el) {
    var w = el.ownerDocument.defaultView;
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(function (t) {
      var Ctor = t.indexOf('pointer') === 0 && w.PointerEvent ? w.PointerEvent : w.MouseEvent;
      el.dispatchEvent(new Ctor(t, { bubbles: true, cancelable: true, view: w, button: 0 }));
    });
  }
  function setVal(input, v) {
    var w = input.ownerDocument.defaultView;
    input.focus();
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(input, v);
    input.dispatchEvent(new w.Event('input', { bubbles: true }));
    input.dispatchEvent(new w.Event('change', { bubbles: true }));
  }
  function pressEnter(input) {
    var w = input.ownerDocument.defaultView;
    ['keydown', 'keypress', 'keyup'].forEach(function (t) {
      input.dispatchEvent(new w.KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    });
    var form = input.closest('form');
    if (form) form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  }
  function clickSearchIcon(dlg) {
    var b = dlg.querySelector('.sapMSFS');
    if (b) realClick(b);
  }
  function results(dlg) {
    var out = [];
    if (!dlg) return out;
    Array.prototype.forEach.call(dlg.querySelectorAll('li.sapMLIB, .sapMLIB'), function (li) {
      var txt = li.innerText || li.textContent || '';
      var m = /Product ID:\s*([A-Za-z0-9\-]+)/i.exec(txt);
      if (m && !out.some(function (o) { return o.li === li; })) {
        var u = /On Hand:\s*[-\d.,]+\s*([A-Za-z0-9]+)/i.exec(txt);
        out.push({ li: li, id: m[1], uom: u ? u[1].toUpperCase() : '' });
      }
    });
    return out;
  }
  async function waitFor(fn, ms) {
    var t0 = Date.now();
    while (Date.now() - t0 < ms) { var v = fn(); if (v) return v; await sleep(250); }
    return fn();
  }
  function findByText(text) {
    var hit = null;
    docs().forEach(function (d) {
      Array.prototype.forEach.call(d.querySelectorAll('button, a, [role=button], .sapMBtn, .sapMLnk'), function (b) {
        if (!hit && visible(b) && (b.innerText || b.textContent || '').trim().toLowerCase() === text) hit = b;
      });
    });
    return hit;
  }
  async function openDialog() {
    if (getDlg()) return true;
    var b = findByText('modify product list');
    if (!b) return false;
    realClick(b);
    return !!(await waitFor(getDlg, 8000));
  }
  function isTicked(li) {
    var cb = li.querySelector('input[type=checkbox]');
    if (cb && cb.checked) return true;
    if (li.classList.contains('sapMLIBSelected')) return true;
    if (li.getAttribute('aria-selected') === 'true') return true;
    var c = li.querySelector('.sapMCb');
    return !!(c && (c.classList.contains('sapMCbMarkChecked') || c.getAttribute('aria-checked') === 'true'));
  }
  async function tick(li) {
    if (isTicked(li)) return true;
    var target = li.querySelector('.sapMCbBg') || li.querySelector('.sapMCb') || li.querySelector('input[type=checkbox]');
    if (target) { realClick(target); await sleep(250); }
    if (!isTicked(li)) { realClick(li); await sleep(250); }
    return isTicked(li);
  }
  function selectedCount(dlg) {
    var m = /Selected:\s*(\d+)/i.exec(dlg.innerText || '');
    return m ? Number(m[1]) : null;
  }
  function clickButton(dlg, label) {
    var btns = dlg.querySelectorAll('button, .sapMBtn');
    for (var i = 0; i < btns.length; i++) {
      if ((btns[i].innerText || btns[i].textContent || '').trim().toLowerCase() === label) { realClick(btns[i]); return true; }
    }
    return false;
  }
  function clickSelectButton(dlg) {
    var btns = dlg.querySelectorAll('button, .sapMBtn');
    for (var i = 0; i < btns.length; i++) {
      if ((btns[i].innerText || btns[i].textContent || '').trim().toLowerCase() === 'select') { realClick(btns[i]); return true; }
    }
    return false;
  }

  // Finds the Quantity box of the product row (outside the dialog) whose Product ID is `material`.
  function findQtyInput(material) {
    var found = null;
    docs().forEach(function (d) {
      Array.prototype.forEach.call(d.querySelectorAll('input'), function (inp) {
        if (found || !visible(inp) || /^(search|checkbox|radio|hidden|button)$/.test(inp.type) || inp.closest('.sapMDialog')) return;
        var node = inp;
        for (var i = 0; i < 12 && node.parentElement; i++) {
          node = node.parentElement;
          var t = node.innerText || '';
          var ids = t.match(/Product ID:/gi) || [];
          if (ids.length > 1) return;
          var m = /Product ID:\s*([A-Za-z0-9\-]+)/i.exec(t);
          if (m) { if (norm(m[1]) === norm(material)) found = inp; return; }
        }
      });
    });
    return found;
  }
  async function setQuantity(material, qty) {
    var inp = await waitFor(function () { return findQtyInput(material); }, 6000);
    if (!inp) return false;
    var w = inp.ownerDocument.defaultView;
    setVal(inp, String(qty));
    ['keydown', 'keyup'].forEach(function (t) {
      inp.dispatchEvent(new w.KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    });
    inp.dispatchEvent(new w.Event('change', { bubbles: true }));
    inp.blur();
    await sleep(500);
    var again = findQtyInput(material) || inp;
    return String(again.value).trim() === String(qty);
  }

  async function searchAndTick(e) {
    var dlg = getDlg();
    if (!dlg) return { ok: false, msg: 'Dialog closed' };
    var input = dlg.querySelector('input.sapMSFI, input[type=search]');
    setVal(input, '');
    await sleep(100);
    setVal(input, e.material);
    await sleep(100);
    pressEnter(input);
    var t0 = Date.now(), clicked = false, match = null, seen = [];
    while (Date.now() - t0 < 9000) {
      await sleep(250);
      dlg = getDlg();
      if (!dlg) return { ok: false, msg: 'Dialog closed' };
      var items = results(dlg);
      seen = items.map(function (x) { return x.id; });
      match = items.filter(function (x) { return norm(x.id) === norm(e.material); })[0];
      if (match) break;
      if (!clicked && Date.now() - t0 > 2500) { clickSearchIcon(dlg); clicked = true; }
    }
    if (!match) {
      return { ok: false, msg: seen.length ? 'No exact match (SAP showed ' + seen.slice(0, 3).join(', ') + ')' : 'Not found in SAP' };
    }
    var want = String(e.uom || '').trim().toUpperCase();
    var sapU = match.uom;
    if (!sapU) return { ok: false, skip: true, msg: 'Skipped - could not read SAP unit (record says ' + (want || '?') + ')' };
    // Quantity in SAP's unit: same unit = as recorded; different unit = convert with the master list numerators.
    var qty = Number(e.quantity), sapQty = qty, note = '';
    if (want && want !== sapU) {
      var nums = e.numerators || {}, a = nums[want], b = nums[sapU];
      if (!a || !b) return { ok: false, skip: true, msg: 'Skipped - record is ' + want + ', SAP is ' + sapU + ', and the numerator for ' + (!a ? want : sapU) + ' is missing in the master list' };
      sapQty = qty * a / b;
      if (!isFinite(sapQty) || sapQty <= 0 || Math.abs(sapQty - Math.round(sapQty)) > 1e-9) {
        return { ok: false, skip: true, msg: 'Skipped - ' + qty + ' ' + want + ' = ' + (Math.round(sapQty * 1e6) / 1e6) + ' ' + sapU + ' (not a whole number)' };
      }
      sapQty = Math.round(sapQty);
      note = ' (' + qty + ' ' + want + ' \u2192 ' + sapQty + ' ' + sapU + ')';
    } else if (!isFinite(sapQty) || sapQty <= 0) {
      return { ok: false, skip: true, msg: 'Skipped - invalid quantity' };
    }
    await sleep(300);
    var ok = await tick(match.li);
    return ok ? { ok: true, msg: 'Added' + note, qty: sapQty, sapUom: sapU, note: note } : { ok: false, msg: 'Found, but could not tick the box' };
  }

  // ---------- App data ----------
  async function loadPending() {
    var key = localStorage.getItem(KEY_NAME);
    if (!key) {
      key = prompt('Own Use Log password (saved on this computer for next time):');
      if (!key) throw new Error('Password needed');
      localStorage.setItem(KEY_NAME, key);
    }
    var res = await fetch(API, { headers: { 'x-api-key': key } });
    if (res.status === 401 || res.status === 403) { localStorage.removeItem(KEY_NAME); throw new Error('Wrong password - click Refresh to try again'); }
    if (!res.ok) throw new Error('App returned ' + res.status);
    var data = await res.json();
    return Array.isArray(data) ? data : (data.entries || []);
  }

  // ---------- Panel ----------
  var panel = document.createElement('div');
  panel.id = PANEL_ID;
  panel.style.cssText = 'position:fixed;top:12px;right:12px;width:380px;max-height:86vh;display:flex;flex-direction:column;background:#fff;color:#2b2350;border:1px solid #cfc8ee;border-radius:12px;box-shadow:0 10px 40px rgba(0,0,0,.45);font:13px/1.35 Arial,sans-serif;z-index:2147483600;';
  document.body.appendChild(panel);

  function el(tag, css, text) { var x = document.createElement(tag); if (css) x.style.cssText = css; if (text != null) x.textContent = text; return x; }
  var head = el('div', 'display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:#4b3a9a;color:#fff;border-radius:11px 11px 0 0;font-weight:700;', 'Own Use → SAP');
  var closeBtn = el('button', 'background:none;border:0;color:#fff;font-size:18px;cursor:pointer;', '✕');
  closeBtn.onclick = function () { panel.remove(); };
  head.appendChild(closeBtn);
  var bar = el('div', 'display:flex;align-items:center;justify-content:space-between;padding:8px 14px;border-bottom:1px solid #e6e2f6;');
  var allLabel = el('label', 'display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:700;');
  var allBox = document.createElement('input'); allBox.type = 'checkbox';
  allLabel.appendChild(allBox); allLabel.appendChild(document.createTextNode('Select all'));
  var refreshBtn = el('button', 'border:1px solid #cfc8ee;background:#f3f0fc;border-radius:7px;padding:4px 10px;cursor:pointer;', 'Refresh');
  bar.appendChild(allLabel); bar.appendChild(refreshBtn);
  var listBox = el('div', 'overflow:auto;flex:1;min-height:60px;');
  var skipBox = el('div', 'display:none;padding:8px 14px;font-size:12px;color:#b3261e;background:#fdecea;border-top:1px solid #f5c6c3;max-height:140px;overflow:auto;');
  var statusLine = el('div', 'padding:8px 14px;font-size:12px;color:#5f5a76;border-top:1px solid #e6e2f6;min-height:18px;');
  var foot = el('div', 'padding:10px 14px;border-top:1px solid #e6e2f6;');
  var goBtn = el('button', 'width:100%;padding:10px;border:0;border-radius:9px;background:#5b46c4;color:#fff;font-weight:700;font-size:14px;cursor:pointer;', 'Push to SAP (0)');
  foot.appendChild(goBtn);
  panel.appendChild(head); panel.appendChild(bar); panel.appendChild(listBox); panel.appendChild(skipBox); panel.appendChild(statusLine); panel.appendChild(foot);

  var entries = [], rows = [], running = false, finished = false;
  function say(t, bad) { statusLine.textContent = t; statusLine.style.color = bad ? '#b3261e' : '#5f5a76'; }
  function updateCount() {
    if (finished) {
      goBtn.textContent = 'Close';
      goBtn.disabled = false;
      goBtn.style.opacity = '1';
      goBtn.style.background = '#1d6b47';
      allBox.disabled = true; refreshBtn.disabled = true;
      return;
    }
    var open = rows.filter(function (r) { return !r.done; });
    var n = open.filter(function (r) { return r.cb.checked; }).length;
    goBtn.textContent = 'Push to SAP (' + n + ')';
    goBtn.disabled = running || n === 0;
    goBtn.style.opacity = goBtn.disabled ? '.5' : '1';
    allBox.checked = open.length > 0 && n === open.length;
  }
  function render() {
    listBox.innerHTML = ''; rows = [];
    if (!entries.length) { listBox.appendChild(el('div', 'padding:16px;text-align:center;color:#5f5a76;', 'No pending records.')); updateCount(); return; }
    entries.forEach(function (e) {
      var line = el('label', 'display:flex;gap:8px;align-items:flex-start;padding:8px 14px;border-bottom:1px solid #f0edfa;cursor:pointer;');
      var cb = document.createElement('input'); cb.type = 'checkbox'; cb.style.marginTop = '3px';
      cb.onchange = updateCount;
      var txt = el('div', 'flex:1;min-width:0;');
      txt.appendChild(el('div', 'font-weight:700;', (e.material || '(no material)') + '  × ' + (e.quantity == null ? '' : e.quantity) + ' ' + (e.uom || '')));
      txt.appendChild(el('div', 'font-size:12px;color:#5f5a76;', e.description || ''));
      var st = el('div', 'font-size:12px;font-weight:700;margin-top:2px;', '');
      txt.appendChild(st);
      line.appendChild(cb); line.appendChild(txt); listBox.appendChild(line);
      rows.push({ e: e, cb: cb, st: st });
    });
    updateCount();
  }
  function mark(r, ok, msg) { r.st.textContent = (ok ? '✓ ' : '✗ ') + msg; r.st.style.color = ok ? '#1d6b47' : '#b3261e'; }

  allBox.onchange = function () { rows.forEach(function (r) { if (!r.done) r.cb.checked = allBox.checked; }); updateCount(); };

  async function refresh() {
    say('Loading pending records...');
    try { entries = await loadPending(); finished = false; render(); say(entries.length + ' pending record(s).'); }
    catch (err) { entries = []; render(); say('Could not load: ' + err.message, true); }
  }
  refreshBtn.onclick = refresh;

  goBtn.onclick = async function () {
    if (finished) { panel.remove(); return; }
    if (running) return;
    running = true; updateCount();
    skipBox.style.display = 'none'; skipBox.innerHTML = '';
    var chosen = rows.filter(function (r) { return r.cb.checked; });
    var seenMat = {}, okCount = 0, failed = [], lastWasTick = false, stop = false;
    for (var i = 0; i < chosen.length && !stop; i++) {
      var r = chosen[i], mat = norm(r.e.material);
      r.st.textContent = ''; 
      if (!mat) { mark(r, false, 'No material number'); failed.push(r.e.material + ' - no material number'); continue; }
      if (seenMat[mat]) { mark(r, true, 'Same material already added'); r.done = true; continue; }
      say('(' + (i + 1) + '/' + chosen.length + ') Opening product list...');
      if (!(await openDialog())) {
        mark(r, false, 'Could not open "Select Products" - open the transfer first');
        failed.push(r.e.material + ' - product list not open');
        stop = true; break;
      }
      say('(' + (i + 1) + '/' + chosen.length + ') Searching ' + r.e.material + '...');
      r.st.textContent = 'Searching...'; r.st.style.color = '#5f5a76';
      var res;
      try { res = await searchAndTick(r.e); } catch (err) { res = { ok: false, msg: 'Error: ' + err.message }; }
      mark(r, res.ok, res.msg);
      if (!res.ok) { failed.push(r.e.material + ' (' + (r.e.description || '') + ') - ' + res.msg); lastWasTick = false; if (res.msg === 'Dialog closed') stop = true; continue; }
      seenMat[mat] = 1; okCount++; lastWasTick = true; r.done = true;
      var dlg2 = getDlg();
      if (!dlg2 || !clickSelectButton(dlg2)) { mark(r, false, 'Ticked, but Select button not found - press it yourself'); stop = true; break; }
      await waitFor(function () { return !getDlg(); }, 6000);
      await sleep(700);
      var qOk = false;
      try { qOk = await setQuantity(r.e.material, res.qty); } catch (err2) { qOk = false; }
      if (qOk) { mark(r, true, 'Added, qty ' + res.qty + ' ' + res.sapUom + (res.note || '')); }
      else {
        mark(r, false, 'Added, but quantity NOT set - type ' + res.qty + ' ' + res.sapUom + ' in SAP yourself');
        failed.push(r.e.material + ' (' + (r.e.description || '') + ') - added, but set quantity ' + res.qty + ' ' + res.sapUom + ' manually');
      }
    }
    // A skipped last item leaves the dialog open with nothing new ticked: close it.
    var leftOpen = getDlg();
    if (leftOpen && !lastWasTick) clickButton(leftOpen, 'cancel');
    var summary = okCount + ' added to SAP, ' + failed.length + ' need attention.';
    if (failed.length) {
      skipBox.style.display = 'block';
      skipBox.innerHTML = '';
      var h = document.createElement('div'); h.style.fontWeight = '700'; h.textContent = 'NOT pushed / needs attention:';
      skipBox.appendChild(h);
      failed.forEach(function (f) { var d = document.createElement('div'); d.textContent = '\u2022 ' + f; skipBox.appendChild(d); });
    }
    say(summary, failed.length > 0);
    // Pushed rows are locked so they can never be pushed twice.
    rows.forEach(function (r) { if (r.done) { r.cb.checked = false; r.cb.disabled = true; } });
    running = false;
    if (rows.length > 0 && rows.every(function (r) { return r.done; })) finished = true;
    updateCount();
  };

  refresh();
})();
