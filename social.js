// Accounts, profiles, matching, chats and leaderboards. Loaded by index.html.
// Only runs once the accounts service (Supabase) is switched on in Vercel.
(function () {
  const $ = (id) => document.getElementById(id);
  const S = (window.Social = { on: false, sb: null, me: null, token: '' });

  // Small helper to build elements safely (text is never treated as HTML).
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el[k] = v;
      else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
    });
    kids.flat().forEach((c) => { if (c != null && c !== false) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }
  const num = (n) => Number(n || 0).toLocaleString();
  function avatar(p, size) {
    const s = 'width:' + size + 'px;height:' + size + 'px;';
    if (p && p.photo_url) return h('img', { class: 'av', src: p.photo_url, alt: '', style: s });
    return h('div', { class: 'av', style: s + 'font-size:' + Math.round(size * 0.42) + 'px' }, ((p && p.display_name) || '?').slice(0, 1).toUpperCase());
  }
  const TABS = ['home', 'match', 'chats', 'top', 'me'];
  function go(tab) {
    if (!S.on && tab !== 'home') {
      // Accounts are not connected yet: these tabs show what is coming instead of an error.
      window.showLocked(tab);
      document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
      $('nav').classList.remove('hidden');
      return;
    }
    window.show(tab);
    document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    $('nav').classList.toggle('hidden', !TABS.includes(tab));
    if (tab === 'home') { window.loadLive(); if (S.on) loadRace(); }
    if (tab === 'match') loadDeck();
    if (tab === 'chats') loadChats();
    if (tab === 'top') loadTop();
    if (tab === 'me') loadMe();
  }
  S.go = go;

  async function refreshMe() {
    const { data, error } = await S.sb.rpc('my_profile');
    if (error) throw error;
    S.me = data;
    return data;
  }
  S.refreshMe = refreshMe;

  // Home: today's top three earners.
  async function loadRace() {
    const { data } = await S.sb.rpc('leaderboard', { p_period: 'day', p_kind: 'earned' });
    const top = (data || []).slice(0, 3), box = $('race'); box.innerHTML = '';
    $('raceWrap').classList.toggle('hidden', top.length === 0);
    top.forEach((r, i) => box.append(h('div', { class: 'rc' }, h('i', {}, String(i + 1)), r.display_name, h('b', {}, '💎 ' + num(r.total)))));
  }

  // ---------- start ----------
  S.init = async function (cfg) {
    S.on = true;
    S.sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    S.sb.auth.onAuthStateChange((ev, session) => { S.token = session ? session.access_token : ''; });
    const { data } = await S.sb.auth.getSession();
    S.token = data.session ? data.session.access_token : '';
    if (!data.session) return false;
    try { await refreshMe(); } catch (e) { return false; }
    if (!S.me) return false;
    if (S.me.banned) { await S.sb.auth.signOut(); $('authErr').textContent = 'This account is suspended.'; return false; }
    return true;
  };

  // ---------- sign in / sign up ----------
  let mode = 'in';
  function authMode(m) {
    mode = m;
    $('authTitle').textContent = m === 'up' ? 'Create your account' : 'Welcome back';
    document.querySelectorAll('.upOnly').forEach((el) => el.classList.toggle('hidden', m !== 'up'));
    $('authGo').textContent = m === 'up' ? 'Create account' : 'Sign in';
    $('authSwap').textContent = m === 'up' ? 'I already have an account' : 'Create an account';
    $('authErr').textContent = '';
  }
  S.showAuth = function () { window.show('auth'); $('nav').classList.add('hidden'); authMode('in'); };
  $('authSwap').onclick = () => authMode(mode === 'up' ? 'in' : 'up');
  $('authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('aEmail').value.trim(), password = $('aPass').value;
    $('authErr').textContent = '';
    if (!email || password.length < 8) { $('authErr').textContent = 'Enter your email and a password of 8 or more characters.'; return; }
    $('authGo').disabled = true;
    try {
      if (mode === 'up') {
        const name = $('aName').value.trim(), bd = $('aBirth').value;
        if (name.length < 2) throw new Error('Enter a name of 2 or more characters.');
        if (!bd) throw new Error('Enter your birthday.');
        const age = (Date.now() - new Date(bd + 'T00:00:00').getTime()) / (365.25 * 864e5);
        if (!(age >= 18)) throw new Error('You must be 18 or older to join.');
        if (!$('aAdult').checked) throw new Error('Confirm that you are 18 or older and agree to the rules.');
        const { data, error } = await S.sb.auth.signUp({ email, password, options: { data: { display_name: name, birthdate: bd } } });
        if (error) throw error;
        if (!data.session) { authMode('in'); $('authErr').textContent = 'Check your email for a confirmation link, then sign in.'; return; }
      } else {
        const { error } = await S.sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      location.reload();
    } catch (err) {
      $('authErr').textContent = /Database error/i.test(err.message || '') ? 'Could not create the account. You must be 18 or older.' : (err.message || 'Something went wrong');
    } finally { $('authGo').disabled = false; }
  });

  // ---------- me ----------
  function loadMe() {
    const m = S.me; if (!m) return;
    const box = $('meBox'); box.innerHTML = '';
    const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', class: 'hidden', id: 'mePhoto' });
    const msg = h('div', { class: 'err' });
    file.onchange = async () => {
      const f = file.files[0]; if (!f) return;
      if (f.size > 5 * 1024 * 1024) { msg.textContent = 'Photo must be under 5 MB.'; return; }
      msg.textContent = 'Uploading…';
      const path = m.id + '/avatar-' + Date.now() + '.' + (f.type.split('/')[1] || 'jpg');
      const up = await S.sb.storage.from('avatars').upload(path, f, { contentType: f.type, upsert: true });
      if (up.error) { msg.textContent = up.error.message; return; }
      const url = S.sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
      const { error } = await S.sb.from('profiles').update({ photo_url: url }).eq('id', m.id);
      if (error) { msg.textContent = error.message; return; }
      await refreshMe(); loadMe();
    };
    const field = (label, id, val, max, multi) => h('label', {}, label, multi
      ? h('textarea', { id, maxlength: max, rows: 3 }, val || '')
      : h('input', { id, type: 'text', maxlength: max, value: val || '' }));
    const open = h('input', { type: 'checkbox', id: 'meOpen' }); open.checked = !!m.open_to_dates;
    const save = h('button', { class: 'primary', type: 'button' }, 'Save profile');
    save.onclick = async () => {
      const upd = { display_name: $('meName').value.trim(), bio: $('meBio').value.trim(), city: $('meCity').value.trim(),
        gender: $('meGender').value.trim(), looking_for: $('meLook').value.trim(), open_to_dates: open.checked };
      if (upd.display_name.length < 2) { msg.textContent = 'Name needs 2 or more characters.'; return; }
      save.disabled = true;
      const { error } = await S.sb.from('profiles').update(upd).eq('id', m.id);
      save.disabled = false;
      msg.textContent = error ? error.message : 'Saved.';
      if (!error) await refreshMe();
    };
    box.append(
      h('div', { class: 'meTop' }, avatar(m, 84), h('div', {}, h('div', { class: 'big' }, m.display_name + ', ' + m.age),
        h('button', { class: 'ghost', type: 'button', onclick: () => file.click() }, m.photo_url ? 'Change photo' : 'Add a photo'))),
      file,
      h('div', { class: 'stats' },
        h('div', {}, h('b', {}, num(m.diamonds)), h('span', {}, 'diamonds to spend')),
        h('div', {}, h('b', {}, num(m.earned)), h('span', {}, 'diamonds earned'))),
      field('Name', 'meName', m.display_name, 24),
      field('About you', 'meBio', m.bio, 300, true),
      field('City', 'meCity', m.city, 40),
      field('I am', 'meGender', m.gender, 20),
      field('Looking for', 'meLook', m.looking_for, 40),
      h('label', { class: 'check' }, open, 'Show me in Match'),
      msg, save,
      h('button', { class: 'ghost', type: 'button', onclick: async () => { await S.sb.auth.signOut(); location.href = location.pathname; } }, 'Sign out'));
  }

  // ---------- match ----------
  let deck = [], dragging = null;
  async function loadDeck() {
    $('matchNote').textContent = '';
    if (deck.length === 0) {
      const { data, error } = await S.sb.rpc('deck', { n: 20 });
      if (error) { $('matchNote').textContent = error.message; return; }
      deck = data || [];
    }
    S.sb.rpc('likes_me').then(({ data }) => {
      const n = (data || []).length;
      $('likesMe').textContent = n ? n + (n === 1 ? ' person likes you. They are first in your stack.' : ' people like you. They are first in your stack.') : '';
    });
    drawCard();
  }
  function drawCard() {
    const p = deck[0], card = $('card');
    card.innerHTML = ''; card.style.transform = ''; card.style.transition = '';
    $('matchBtns').classList.toggle('hidden', !p);
    if (!p) { card.append(h('div', { class: 'emptyCard' }, 'No one new right now. Check back soon.')); return; }
    if (p.photo_url) card.append(h('img', { src: p.photo_url, alt: '' })); else card.append(h('div', { class: 'noPhoto' }, p.display_name.slice(0, 1).toUpperCase()));
    card.append(h('div', { class: 'stamp like', id: 'stLike' }, 'LIKE'), h('div', { class: 'stamp pass', id: 'stPass' }, 'PASS'),
      h('div', { class: 'cardInfo' }, h('div', { class: 'big' }, p.display_name + ', ' + p.age),
        (p.city || p.looking_for) ? h('small', {}, [p.city, p.looking_for && 'Looking for ' + p.looking_for].filter(Boolean).join(' · ')) : null,
        p.bio ? h('p', {}, p.bio) : null,
        h('button', { class: 'tiny', type: 'button', onclick: () => openReport({ target: p.id, name: p.display_name, block: true }) }, 'Report or block')));
  }
  async function swipe(like) {
    const p = deck.shift(); if (!p) return;
    const card = $('card');
    card.style.transition = 'transform .25s'; card.style.transform = 'translateX(' + (like ? 500 : -500) + 'px) rotate(' + (like ? 18 : -18) + 'deg)';
    const { data, error } = await S.sb.rpc('swipe', { target: p.id, is_like: like });
    if (error) $('matchNote').textContent = error.message;
    setTimeout(() => {
      if (data === true) { $('itsName').textContent = 'You and ' + p.display_name + ' liked each other.'; $('itsMatch').classList.remove('hidden'); }
      if (deck.length === 0) loadDeck(); else drawCard();
    }, 230);
  }
  $('btnLike').onclick = () => swipe(true);
  $('btnPass').onclick = () => swipe(false);
  $('btnUndo').onclick = async () => {
    const { data } = await S.sb.rpc('undo_swipe');
    if (!data) { $('matchNote').textContent = 'Nothing to undo.'; return; }
    deck = []; loadDeck();
  };
  $('itsKeep').onclick = () => $('itsMatch').classList.add('hidden');
  $('itsChat').onclick = () => { $('itsMatch').classList.add('hidden'); go('chats'); };
  // drag the card left or right
  const cardEl = $('card');
  cardEl.addEventListener('pointerdown', (e) => { if (!deck[0] || e.target.closest('button')) return; dragging = { x: e.clientX, dx: 0 }; cardEl.setPointerCapture(e.pointerId); });
  cardEl.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    dragging.dx = e.clientX - dragging.x;
    cardEl.style.transform = 'translateX(' + dragging.dx + 'px) rotate(' + dragging.dx / 18 + 'deg)';
    const a = $('stLike'), b = $('stPass');
    if (a) a.style.opacity = Math.max(0, Math.min(1, dragging.dx / 90));
    if (b) b.style.opacity = Math.max(0, Math.min(1, -dragging.dx / 90));
  });
  const endDrag = () => {
    if (!dragging) return;
    const dx = dragging.dx; dragging = null;
    if (Math.abs(dx) > 110) swipe(dx > 0); else { cardEl.style.transition = 'transform .2s'; cardEl.style.transform = ''; drawCard(); }
  };
  cardEl.addEventListener('pointerup', endDrag);
  cardEl.addEventListener('pointercancel', endDrag);

  // ---------- chats ----------
  let thread = null, channel = null;
  async function loadChats() {
    const list = $('chatList'); list.innerHTML = '';
    const { data, error } = await S.sb.rpc('my_matches');
    if (error) { list.append(h('div', { class: 'err' }, error.message)); return; }
    if (!data || !data.length) { list.append(h('div', { class: 'emptyCard' }, 'No matches yet. Like someone in Match to start a chat.')); return; }
    data.forEach((m) => list.append(h('button', { class: 'rowBtn', type: 'button', onclick: () => openThread(m) },
      avatar(m, 48), h('span', { class: 'g' }, m.display_name, h('small', {}, m.last_body || 'Say hi'))))); 
  }
  function bubble(m) { return h('div', { class: 'bub' + (m.sender === S.me.id ? ' mine' : '') }, m.body); }
  async function openThread(m) {
    thread = m;
    window.show('thread'); $('nav').classList.add('hidden');
    $('thName').textContent = m.display_name;
    const box = $('thMsgs'); box.innerHTML = '';
    const { data, error } = await S.sb.from('messages').select('id,sender,body,created_at').eq('match_id', m.match_id).order('created_at', { ascending: true }).limit(200);
    if (error) box.append(h('div', { class: 'err' }, error.message));
    (data || []).forEach((x) => box.append(bubble(x)));
    box.scrollTop = box.scrollHeight;
    if (channel) S.sb.removeChannel(channel);
    channel = S.sb.channel('m-' + m.match_id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'match_id=eq.' + m.match_id }, (p) => {
        if (p.new.sender === S.me.id) return;   // mine is already on screen
        box.append(bubble(p.new)); box.scrollTop = box.scrollHeight;
      }).subscribe();
  }
  $('thBack').onclick = () => { if (channel) { S.sb.removeChannel(channel); channel = null; } thread = null; go('chats'); };
  $('thMore').onclick = () => thread && openReport({ target: thread.other_id, name: thread.display_name, block: true, after: () => $('thBack').click() });
  $('thForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = $('thSay').value.trim(); if (!body || !thread) return;
    $('thSay').value = '';
    const el = bubble({ sender: S.me.id, body }); $('thMsgs').append(el); $('thMsgs').scrollTop = $('thMsgs').scrollHeight;
    const { error } = await S.sb.from('messages').insert({ match_id: thread.match_id, sender: S.me.id, body });
    if (error) { el.classList.add('failed'); el.textContent = body + ' (not sent)'; }
  });

  // ---------- leaderboards and records ----------
  let period = 'day', kind = 'earned';
  async function loadTop() {
    document.querySelectorAll('#topPeriod button').forEach((b) => b.classList.toggle('on', b.dataset.v === period));
    document.querySelectorAll('#topKind button').forEach((b) => b.classList.toggle('on', b.dataset.v === kind));
    const list = $('topList'); list.innerHTML = '';
    if (period === 'records') {
      const { data, error } = await S.sb.rpc('records');
      if (error) { list.append(h('div', { class: 'err' }, error.message)); return; }
      const row = (label, r, extra) => list.append(h('div', { class: 'rowBtn' }, h('span', { class: 'g' }, label,
        h('small', {}, r ? r.name + (extra ? extra(r) : '') : 'No record yet')), r ? h('b', { class: 'dia' }, num(r.total)) : null));
      row('Biggest single gift', data.biggest_gift, (r) => ' sent ' + r.gift + ' to ' + r.to);
      row('Most diamonds in one day', data.best_day, (r) => ' on ' + r.day);
      row('Top earner of all time', data.top_earner);
      row('Top gifter of all time', data.top_gifter);
      row('Most gifts received', data.most_gifts);
      return;
    }
    const { data, error } = await S.sb.rpc('leaderboard', { p_period: period, p_kind: kind });
    if (error) { list.append(h('div', { class: 'err' }, error.message)); return; }
    if (!data || !data.length) { list.append(h('div', { class: 'emptyCard' }, 'No gifts yet for this board. Be the first.')); return; }
    data.forEach((r, i) => list.append(h('div', { class: 'rowBtn' + (S.me && r.user_id === S.me.id ? ' meRow' : '') },
      h('b', { class: 'rank' }, String(i + 1)), avatar(r, 40), h('span', { class: 'g' }, r.display_name), h('b', { class: 'dia' }, num(r.total)))));
  }
  document.querySelectorAll('#topPeriod button').forEach((b) => { b.onclick = () => { period = b.dataset.v; $('topKind').classList.toggle('hidden', period === 'records'); loadTop(); }; });
  document.querySelectorAll('#topKind button').forEach((b) => { b.onclick = () => { kind = b.dataset.v; loadTop(); }; });

  // ---------- report / block ----------
  let rep = null;
  function openReport(o) {
    rep = o; $('repTitle').textContent = 'Report ' + (o.name || 'this stream'); $('repMsg').textContent = '';
    $('repBlock').classList.toggle('hidden', !o.block); $('report').classList.remove('hidden');
  }
  S.openReport = openReport;
  document.querySelectorAll('#repReasons button').forEach((b) => {
    b.onclick = async () => {
      if (!rep) return;
      const { error } = await S.sb.from('reports').insert({ reporter: S.me.id, target_id: rep.target || null, room: rep.room || '', reason: b.textContent });
      $('repMsg').textContent = error ? error.message : 'Thanks. We will review it.';
    };
  });
  $('repBlock').onclick = async () => {
    if (!rep || !rep.target) return;
    const { error } = await S.sb.from('blocks').insert({ blocker: S.me.id, blocked: rep.target });
    if (error && !/duplicate/i.test(error.message)) { $('repMsg').textContent = error.message; return; }
    $('report').classList.add('hidden'); deck = deck.filter((p) => p.id !== rep.target);
    if (rep.after) rep.after(); else drawCard();
  };
  $('repClose').onclick = () => $('report').classList.add('hidden');

  document.querySelectorAll('#nav button').forEach((b) => { b.onclick = () => go(b.dataset.tab); });
})();
