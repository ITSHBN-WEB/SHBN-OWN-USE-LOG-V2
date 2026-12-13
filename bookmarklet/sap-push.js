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

  // Searches SAP for `material` and returns the exact Product ID match and its unit.
  async function findProduct(material) {
    var dlg = getDlg();
    if (!dlg) return { ok: false, msg: 'Dialog closed' };
    var input = dlg.querySelector('input.sapMSFI, input[type=search]');
    setVal(input, '');
    await sleep(100);
    setVal(input, material);
    await sleep(100);
    pressEnter(input);
    var t0 = Date.now(), clicked = false, match = null, seen = [];
    while (Date.now() - t0 < 9000) {
      await sleep(250);
      dlg = getDlg();
      if (!dlg) return { ok: false, msg: 'Dialog closed' };
      var items = results(dlg);
      seen = items.map(function (x) { return x.id; });
      match = items.filter(function (x) { return norm(x.id) === norm(material); })[0];
      if (match) break;
      if (!clicked && Date.now() - t0 > 2500) { clickSearchIcon(dlg); clicked = true; }
    }
    if (!match) {
      return { ok: false, msg: seen.length ? 'No exact match (SAP showed ' + seen.slice(0, 3).join(', ') + ')' : 'Not found in SAP' };
    }
    if (!match.uom) return { ok: false, msg: 'Skipped - could not read the unit SAP shows for this product' };
    return { ok: true, match: match, sapUom: match.uom };
  }

  // One record's quantity expressed in SAP's unit (same unit = as recorded; otherwise via numerators).
  function convertQty(e, sapU) {
    var want = String(e.uom || '').trim().toUpperCase();
    var qty = Number(e.quantity);
    if (!isFinite(qty) || qty <= 0) return { ok: false, msg: 'Skipped - invalid quantity' };
    if (!want || want === sapU) return { ok: true, qty: qty, text: qty + ' ' + sapU };
    var nums = e.numerators || {}, a = nums[want], b = nums[sapU];
    if (!a || !b) return { ok: false, msg: 'Skipped - record is ' + want + ', SAP is ' + sapU + ', and the numerator for ' + (!a ? want : sapU) + ' is missing in the master list' };
    var conv = qty * a / b;
    if (!isFinite(conv) || conv <= 0 || Math.abs(conv - Math.round(conv)) > 1e-9) {
      return { ok: false, msg: 'Skipped - ' + qty + ' ' + want + ' = ' + (Math.round(conv * 1e6) / 1e6) + ' ' + sapU + ' (not a whole number)' };
    }
    conv = Math.round(conv);
    return { ok: true, qty: conv, text: qty + ' ' + want + (want === sapU ? '' : ' \u2192 ' + conv + ' ' + sapU) };
  }

  // ---------- App data ----------
  function getKey() {
    var key = localStorage.getItem(KEY_NAME);
    if (!key) {
      key = prompt('Own Use Log password (saved on this computer for next time):');
      if (!key) throw new Error('Password needed');
      localStorage.setItem(KEY_NAME, key);
    }
    return key;
  }
  // Tells the app these records were pushed, so the next person is warned. Returns saved entries or null.
  async function recordPushes(items) {
    try {
      var res = await fetch(API, { method: 'POST', headers: { 'x-api-key': getKey(), 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'mark-sap-pushed', entries: items }) });
      if (!res.ok) return null;
      var data = await res.json();
      return data.entries || null;
    } catch (e) { return null; }
  }
  async function loadPending() {
    var key = getKey();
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
  allLabel.appendChild(allBox); allLabel.appendChild(document.createTextNode('Select all on this page'));
  var refreshBtn = el('button', 'border:1px solid #cfc8ee;background:#f3f0fc;border-radius:7px;padding:4px 10px;cursor:pointer;', 'Refresh');
  bar.appendChild(allLabel); bar.appendChild(refreshBtn);
  var listBox = el('div', 'overflow:auto;flex:1;min-height:60px;');
  var pager = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 14px;border-top:1px solid #e6e2f6;font-size:12px;color:#5f5a76;');
  var prevBtn = el('button', 'border:1px solid #cfc8ee;background:#f3f0fc;border-radius:7px;padding:3px 10px;cursor:pointer;', 'Prev');
  var nextBtn = el('button', 'border:1px solid #cfc8ee;background:#f3f0fc;border-radius:7px;padding:3px 10px;cursor:pointer;', 'Next');
  var pageInfo = el('div', 'flex:1;text-align:center;');
  var sizeSel = document.createElement('select'); sizeSel.style.cssText = 'border:1px solid #cfc8ee;border-radius:6px;padding:2px;';
  [10, 20, 50].forEach(function (n) { var o = document.createElement('option'); o.value = n; o.textContent = n + ' / page'; sizeSel.appendChild(o); });
  pager.appendChild(prevBtn); pager.appendChild(pageInfo); pager.appendChild(nextBtn); pager.appendChild(sizeSel);
  var skipBox = el('div', 'display:none;padding:8px 14px;font-size:12px;color:#b3261e;background:#fdecea;border-top:1px solid #f5c6c3;max-height:140px;overflow:auto;');
  var statusLine = el('div', 'padding:8px 14px;font-size:12px;color:#5f5a76;border-top:1px solid #e6e2f6;min-height:18px;');
  var foot = el('div', 'padding:10px 14px;border-top:1px solid #e6e2f6;');
  var goBtn = el('button', 'width:100%;padding:10px;border:0;border-radius:9px;background:#5b46c4;color:#fff;font-weight:700;font-size:14px;cursor:pointer;', 'Push to SAP (0)');
  foot.appendChild(goBtn);
  panel.appendChild(head); panel.appendChild(bar); panel.appendChild(listBox); panel.appendChild(pager); panel.appendChild(skipBox); panel.appendChild(statusLine); panel.appendChild(foot);

  var entries = [], rows = [], running = false, finished = false, page = 0, pageSize = 10;
  function say(t, bad) { statusLine.textContent = t; statusLine.style.color = bad ? '#b3261e' : '#5f5a76'; }
  function pageRows() { return rows.slice(page * pageSize, page * pageSize + pageSize); }
  function totalPages() { return Math.max(1, Math.ceil(rows.length / pageSize)); }
  function applyPage() {
    if (page >= totalPages()) page = totalPages() - 1;
    if (page < 0) page = 0;
    rows.forEach(function (r, i) { r.line.style.display = (i >= page * pageSize && i < page * pageSize + pageSize) ? 'flex' : 'none'; });
    listBox.scrollTop = 0;
    updateCount();
  }
  function updateCount() {
    var tp = totalPages();
    prevBtn.disabled = running || page <= 0; nextBtn.disabled = running || page >= tp - 1; sizeSel.disabled = running;
    prevBtn.style.opacity = prevBtn.disabled ? '.5' : '1'; nextBtn.style.opacity = nextBtn.disabled ? '.5' : '1';
    if (finished) {
      goBtn.textContent = 'Close';
      goBtn.disabled = false;
      goBtn.style.opacity = '1';
      goBtn.style.background = '#1d6b47';
      allBox.disabled = true; refreshBtn.disabled = true; prevBtn.disabled = true; nextBtn.disabled = true; sizeSel.disabled = true;
      return;
    }
    var open = pageRows().filter(function (r) { return !r.done; });
    var n = open.filter(function (r) { return r.cb.checked; }).length;
    var other = rows.filter(function (r) { return !r.done && r.cb.checked && pageRows().indexOf(r) === -1; }).length;
    pageInfo.textContent = 'Page ' + (page + 1) + ' of ' + tp + ' \u00b7 ' + rows.length + ' records' + (other ? ' \u00b7 ' + other + ' ticked on other pages' : '');
    goBtn.textContent = 'Push to SAP (' + n + ' on this page)';
    goBtn.disabled = running || n === 0;
    goBtn.style.opacity = goBtn.disabled ? '.5' : '1';
    allBox.checked = open.length > 0 && n === open.length;
  }
  function badgeText(e) {
    var c = e.sapPushCount || 0;
    return c > 0 ? 'Already pushed ' + c + '\u00d7 \u00b7 last ' + (e.sapLastPushedAt || '') : '';
  }
  function updateBadge(r) {
    var t = badgeText(r.e);
    r.badge.textContent = t; r.badge.style.display = t ? 'inline-block' : 'none';
  }
  function render() {
    listBox.innerHTML = ''; rows = [];
    if (!entries.length) { listBox.appendChild(el('div', 'padding:16px;text-align:center;color:#5f5a76;', 'No pending records.')); pageInfo.textContent = ''; updateCount(); return; }
    entries.forEach(function (e, idx) {
      var line = el('label', 'display:flex;gap:8px;align-items:flex-start;padding:8px 14px;border-bottom:1px solid #f0edfa;cursor:pointer;');
      var cb = document.createElement('input'); cb.type = 'checkbox'; cb.style.marginTop = '3px';
      cb.onchange = updateCount;
      var txt = el('div', 'flex:1;min-width:0;');
      txt.appendChild(el('div', 'font-weight:700;', (idx + 1) + '. ' + (e.material || '(no material)') + '  \u00d7 ' + (e.quantity == null ? '' : e.quantity) + ' ' + (e.uom || '')));
      txt.appendChild(el('div', 'font-size:12px;color:#5f5a76;', e.description || ''));
      txt.appendChild(el('div', 'font-size:11px;color:#8a85a3;', (e.date || '') + (e.claimBy ? ' \u00b7 ' + e.claimBy : '')));
      var badge = el('div', 'display:none;margin-top:3px;padding:1px 7px;border-radius:9px;background:#fff1cc;color:#8a5a00;font-size:11px;font-weight:700;', '');
      txt.appendChild(badge);
      var st = el('div', 'font-size:12px;font-weight:700;margin-top:2px;', '');
      txt.appendChild(st);
      line.appendChild(cb); line.appendChild(txt); listBox.appendChild(line);
      var row = { e: e, cb: cb, st: st, line: line, badge: badge };
      rows.push(row); updateBadge(row);
    });
    applyPage();
  }
  function mark(r, ok, msg) { r.st.textContent = (ok ? '✓ ' : '✗ ') + msg; r.st.style.color = ok ? '#1d6b47' : '#b3261e'; }

  allBox.onchange = function () { pageRows().forEach(function (r) { if (!r.done) r.cb.checked = allBox.checked; }); updateCount(); };
  prevBtn.onclick = function () { page--; applyPage(); };
  nextBtn.onclick = function () { page++; applyPage(); };
  sizeSel.onchange = function () { pageSize = Number(sizeSel.value); page = 0; applyPage(); };

  async function refresh() {
    say('Loading pending records...');
    try { entries = await loadPending(); finished = false; page = 0; render(); say(entries.length + ' pending record(s).'); }
    catch (err) { entries = []; render(); say('Could not load: ' + err.message, true); }
  }
  refreshBtn.onclick = refresh;

  goBtn.onclick = async function () {
    if (finished) { panel.remove(); return; }
    if (running) return;
    running = true; updateCount();
    skipBox.style.display = 'none'; skipBox.innerHTML = '';
    var chosen = pageRows().filter(function (r) { return r.cb.checked && !r.done; });
    var again = chosen.filter(function (r) { return (r.e.sapPushCount || 0) > 0; });
    if (again.length) {
      var msg = 'These records were ALREADY pushed to SAP:\n\n' + again.map(function (r) {
        return '\u2022 ' + r.e.material + ' \u00d7 ' + r.e.quantity + ' ' + (r.e.uom || '') + ' \u2013 pushed ' + r.e.sapPushCount + '\u00d7, last ' + r.e.sapLastPushedAt;
      }).join('\n') + '\n\nPush them again?';
      if (!window.confirm(msg)) { say('Cancelled - nothing was pushed.'); running = false; updateCount(); return; }
    }
    var okCount = 0, failed = [], lastWasTick = false, stop = false;

    // Group records of the same material: SAP gets ONE line per material with the summed quantity.
    var groups = [], byMat = {};
    chosen.forEach(function (r) {
      var mat = norm(r.e.material);
      if (!mat) { mark(r, false, 'No material number'); failed.push((r.e.material || '(blank)') + ' - no material number'); return; }
      r.st.textContent = '';
      if (!byMat[mat]) { byMat[mat] = { mat: mat, material: r.e.material, rows: [] }; groups.push(byMat[mat]); }
      byMat[mat].rows.push(r);
    });
    function fail(r, msg) { mark(r, false, msg); failed.push(r.e.material + ' ' + (r.e.quantity == null ? '' : r.e.quantity) + ' ' + (r.e.uom || '') + ' (' + (r.e.description || '') + ') - ' + msg); }

    for (var gi = 0; gi < groups.length && !stop; gi++) {
      var g = groups[gi], tag = '(' + (gi + 1) + '/' + groups.length + ') ';
      say(tag + 'Opening product list...');
      if (!(await openDialog())) {
        g.rows.forEach(function (r) { fail(r, 'Could not open "Select Products" - open the transfer first'); });
        stop = true; break;
      }
      say(tag + 'Searching ' + g.material + (g.rows.length > 1 ? ' (' + g.rows.length + ' records)' : '') + '...');
      g.rows.forEach(function (r) { r.st.textContent = 'Searching...'; r.st.style.color = '#5f5a76'; });
      var f;
      try { f = await findProduct(g.material); } catch (err) { f = { ok: false, msg: 'Error: ' + err.message }; }
      if (!f.ok) {
        g.rows.forEach(function (r) { fail(r, f.msg); });
        lastWasTick = false;
        if (f.msg === 'Dialog closed') stop = true;
        continue;
      }
      // Convert each record to SAP's unit; records that cannot be converted are skipped on their own.
      var valid = [], total = 0;
      g.rows.forEach(function (r) {
        var c = convertQty(r.e, f.sapUom);
        if (c.ok) { valid.push({ r: r, c: c }); total += c.qty; } else { fail(r, c.msg); }
      });
      if (!valid.length) { lastWasTick = false; continue; }
      await sleep(300);
      if (!(await tick(f.match.li))) {
        valid.forEach(function (v) { fail(v.r, 'Found, but could not tick the box'); });
        lastWasTick = false; continue;
      }
      lastWasTick = true;
      var dlg2 = getDlg();
      if (!dlg2 || !clickSelectButton(dlg2)) {
        valid.forEach(function (v) { fail(v.r, 'Ticked, but Select button not found - press it yourself'); });
        stop = true; break;
      }
      await waitFor(function () { return !getDlg(); }, 6000);
      await sleep(700);
      var qOk = false;
      try { qOk = await setQuantity(g.material, total); } catch (err2) { qOk = false; }
      var sumText = valid.length > 1 ? valid.map(function (v) { return v.c.text; }).join(' + ') + ' = ' + total + ' ' + f.sapUom : valid[0].c.text;
      valid.forEach(function (v) {
        v.r.done = true; okCount++; v.r.pushQty = v.c.qty; v.r.pushUom = f.sapUom;
        if (qOk) { mark(v.r, true, valid.length > 1 ? 'Added in total ' + total + ' ' + f.sapUom + ' (' + sumText + ')' : 'Added, qty ' + total + ' ' + f.sapUom + (v.c.text !== total + ' ' + f.sapUom ? ' (' + v.c.text + ')' : '')); }
        else { fail(v.r, 'Added, but quantity NOT set - type ' + total + ' ' + f.sapUom + ' in SAP yourself'); }
      });
    }
    // Save push history for everything that reached SAP in this run.
    var pushedRows = chosen.filter(function (r) { return r.done; });
    var historyNote = '';
    if (pushedRows.length) {
      var saved = await recordPushes(pushedRows.map(function (r) { return { id: r.e.id, qty: r.pushQty, uom: r.pushUom }; }));
      if (saved) {
        saved.forEach(function (x) {
          pushedRows.forEach(function (r) { if (Number(r.e.id) === Number(x.id)) { r.e.sapPushCount = x.sapPushCount; r.e.sapLastPushedAt = x.sapLastPushedAt; r.e.sapQty = x.sapQty; r.e.sapUom = x.sapUom; updateBadge(r); } });
        });
      } else {
        historyNote = ' (push history could not be saved)';
        failed.push('Push history was NOT saved for the records above - the next person will not see a warning.');
      }
    }
    // A skipped last item leaves the dialog open with nothing new ticked: close it.
    var leftOpen = getDlg();
    if (leftOpen && !lastWasTick) clickButton(leftOpen, 'cancel');
    var summary = okCount + ' added to SAP, ' + failed.length + ' need attention.' + historyNote;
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
