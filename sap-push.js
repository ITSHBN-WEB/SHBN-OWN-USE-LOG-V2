/* SHBN Own Use Log -> SAP "Select Products for Transfer" push (bookmarklet source).
   Run it while the "Select Products for Transfer" dialog is open in SAP. */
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
      var m = /Product ID:\s*([A-Za-z0-9\-]+)/i.exec(li.innerText || li.textContent || '');
      if (m && !out.some(function (o) { return o.li === li; })) out.push({ li: li, id: m[1] });
    });
    return out;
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
  function clickSelectButton(dlg) {
    var btns = dlg.querySelectorAll('button, .sapMBtn');
    for (var i = 0; i < btns.length; i++) {
      if ((btns[i].innerText || btns[i].textContent || '').trim().toLowerCase() === 'select') { realClick(btns[i]); return true; }
    }
    return false;
  }

  async function searchAndTick(e) {
    var dlg = getDlg();
    if (!dlg) return { ok: false, msg: 'Dialog closed' };
    var input = dlg.querySelector('input.sapMSFI, input[type=search]');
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
    await sleep(300);
    var ok = await tick(match.li);
    return ok ? { ok: true, msg: 'Ticked' } : { ok: false, msg: 'Found, but could not tick the box' };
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
  var statusLine = el('div', 'padding:8px 14px;font-size:12px;color:#5f5a76;border-top:1px solid #e6e2f6;min-height:18px;');
  var foot = el('div', 'padding:10px 14px;border-top:1px solid #e6e2f6;');
  var goBtn = el('button', 'width:100%;padding:10px;border:0;border-radius:9px;background:#5b46c4;color:#fff;font-weight:700;font-size:14px;cursor:pointer;', 'Push to SAP (0)');
  foot.appendChild(goBtn);
  panel.appendChild(head); panel.appendChild(bar); panel.appendChild(listBox); panel.appendChild(statusLine); panel.appendChild(foot);

  var entries = [], rows = [], running = false;
  function say(t, bad) { statusLine.textContent = t; statusLine.style.color = bad ? '#b3261e' : '#5f5a76'; }
  function updateCount() {
    var n = rows.filter(function (r) { return r.cb.checked; }).length;
    goBtn.textContent = 'Push to SAP (' + n + ')';
    goBtn.disabled = running || n === 0;
    goBtn.style.opacity = goBtn.disabled ? '.5' : '1';
    allBox.checked = rows.length > 0 && n === rows.length;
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

  allBox.onchange = function () { rows.forEach(function (r) { r.cb.checked = allBox.checked; }); updateCount(); };

  async function refresh() {
    say('Loading pending records...');
    try { entries = await loadPending(); render(); say(entries.length + ' pending record(s).'); }
    catch (err) { entries = []; render(); say('Could not load: ' + err.message, true); }
  }
  refreshBtn.onclick = refresh;

  goBtn.onclick = async function () {
    var dlg = getDlg();
    if (!dlg) { say('Open "Select Products for Transfer" in SAP first, then press Push again.', true); return; }
    running = true; updateCount();
    var chosen = rows.filter(function (r) { return r.cb.checked; });
    var seenMat = {}, okCount = 0, failCount = 0;
    for (var i = 0; i < chosen.length; i++) {
      var r = chosen[i], mat = norm(r.e.material);
      if (!mat) { mark(r, false, 'No material number'); failCount++; continue; }
      if (seenMat[mat]) { mark(r, true, 'Same material already ticked'); continue; }
      say('(' + (i + 1) + '/' + chosen.length + ') Searching ' + r.e.material + '...');
      r.st.textContent = 'Searching...'; r.st.style.color = '#5f5a76';
      var res;
      try { res = await searchAndTick(r.e); } catch (err) { res = { ok: false, msg: 'Error: ' + err.message }; }
      mark(r, res.ok, res.msg);
      if (res.ok) { seenMat[mat] = 1; okCount++; } else { failCount++; }
      if (res.msg === 'Dialog closed') break;
    }
    var finalDlg = getDlg(), summary = okCount + ' ticked, ' + failCount + ' not ticked.';
    if (finalDlg && okCount > 0) {
      var cnt = selectedCount(finalDlg);
      if (cnt !== null && cnt < okCount) {
        say(summary + ' SAP shows only "Selected: ' + cnt + '" - Select NOT pressed. Please check the list.', true);
      } else if (clickSelectButton(finalDlg)) {
        say(summary + ' Select pressed.');
      } else {
        say(summary + ' Could not find the Select button - press it yourself.', true);
      }
    } else {
      say(summary + (okCount === 0 ? ' Nothing to select.' : ''), okCount === 0);
    }
    running = false; updateCount();
  };

  refresh();
})();
