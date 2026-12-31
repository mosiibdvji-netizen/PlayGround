/* Detail Map — game logic */
(() => {
  'use strict';

  const CASES = [
    {
      id: 'dawn', label: 'Dawn', edition: 'Edition 01', period: 'dawn', clock: '06:30', title: 'The Dawn Edition',
      brief: 'The presses are rolling on the morning edition, but four details have wandered off the map overnight. Find them before the ink dries.',
      details: [
        { id: 'gull', name: 'Lunch on the Wing', clue: 'A gull near the harbor has helped itself to the fishmonger’s lunch.' },
        { id: 'fountain', name: 'A Fish Out of Water', clue: 'A fish is leaping straight out of the Crown Square fountain.' },
        { id: 'clock', name: 'The Thirteenth Hour', clue: 'The clock tower on Lantern Hill is keeping a thirteenth hour.' },
        { id: 'tram', name: 'Conductor Goose', clue: 'The tram on King’s Road has a goose for a conductor.' }
      ]
    },
    {
      id: 'dusk', label: 'Dusk', edition: 'Edition 02', period: 'dusk', clock: '18:15', title: 'The Evening Edition',
      brief: 'Rush hour in Port Meridian, and the city is showing its odd side. Four fresh details are hiding in plain sight — the evening edition needs your eye.',
      details: [
        { id: 'sign', name: 'Turned Around', clue: 'The bookshop on Quill Street has hung its sign upside down.' },
        { id: 'umbrella', name: 'Inside-Out Umbrella', clue: 'At Tinker’s Row, one umbrella has been blown inside out.' },
        { id: 'postbox', name: 'Party Post', clue: 'The postbox by the station is wearing a party hat.' },
        { id: 'statue', name: 'Cone of Honour', clue: 'The statue in Alder Park has a traffic cone on its head.' }
      ]
    },
    {
      id: 'night', label: 'Night', edition: 'Edition 03', period: 'night', clock: '23:50', title: 'The Midnight Edition',
      brief: 'The final edition goes to press at midnight. Under the lamps, four more details are up to something strange. One last sweep of the map, Detail Officer.',
      details: [
        { id: 'lantern', name: 'Lantern in the Oak', clue: 'Someone has hung a glowing lantern in the oldest oak in Alder Park.' },
        { id: 'moon', name: 'Moon on the Vane', clue: 'The crescent moon has been caught on the Grand Hotel’s weathervane.' },
        { id: 'duck', name: 'Rubber Duck Ahoy', clue: 'A giant rubber duck has joined the fleet in Meridian Bay.' },
        { id: 'lighthouse', name: 'Beam on the Town', clue: 'The lighthouse at Old Harbor is shining its beam inland, over the town.' }
      ]
    }
  ];

  const MAX_ZOOM = 360; // smallest viewBox width
  const HINTS_PER_CASE = 3;
  const FOUND_POINTS = 200;
  const STREAK_BONUS = 25;
  const WRONG_PENALTY = 40;
  const HINT_COST = 75;
  const TIME_BONUS = 300;
  const UNUSED_LENS_BONUS = 40;

  const $ = (id) => document.getElementById(id);
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const fmtTime = (ms) => {
    const total = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  };

  const els = {
    app: $('app'), caseTrack: $('caseTrack'), scoreValue: $('scoreValue'), timeValue: $('timeValue'),
    soundBtn: $('soundBtn'), helpBtn: $('helpBtn'), caseKicker: $('caseKicker'), caseTitle: $('caseTitle'),
    caseStamp: $('caseStamp'), caseBrief: $('caseBrief'), progressTrack: $('progressTrack'), foundLabel: $('foundLabel'),
    clueList: $('clueList'), prevClue: $('prevClue'), nextClue: $('nextClue'), mobileClueCount: $('mobileClueCount'),
    mapHost: $('mapHost'), mapLoading: $('mapLoading'), mapToast: $('mapToast'), mapFrame: $('mapFrame'),
    zoomIn: $('zoomIn'), zoomOut: $('zoomOut'), zoomReset: $('zoomReset'), hintBtn: $('hintBtn'), hintCount: $('hintCount'),
    streakChip: $('streakChip'), streakValue: $('streakValue'), introOverlay: $('introOverlay'), startBtn: $('startBtn'),
    startLabel: $('startLabel'), helpOverlay: $('helpOverlay'), helpClose: $('helpClose'), helpDone: $('helpDone'),
    restartLink: $('restartLink'), resultOverlay: $('resultOverlay'), resultStamp: $('resultStamp'),
    resultKicker: $('resultKicker'), resultTitle: $('resultTitle'), resultSub: $('resultSub'), resultStats: $('resultStats'),
    resultPrimary: $('resultPrimary'), resultSecondary: $('resultSecondary'), liveRegion: $('liveRegion')
  };

  const state = {
    ready: false, phase: 'intro', caseIndex: 0, order: [], selected: 0, found: 0, streak: 0,
    score: 0, caseScore: 0, wrongs: 0, hintsLeft: HINTS_PER_CASE, caseElapsed: 0, timerStart: 0, timerRunning: false,
    results: [], soundOn: true, helpOpen: false, lastFocus: null
  };

  let svg = null, fxLayer = null, detailGroups = [], detailPos = {}, clueEls = [], segEls = [], stepEls = [];
  const view = { x: 0, y: 0, w: 1000 };
  let toastTimer = 0, hintTimer = 0, suppressClick = false, suppressTimer = 0;
  const pointers = new Map();
  let drag = null, pinch = null;

  /* ---------------- Sound ---------------- */
  const sound = {
    ctx: null,
    init() {
      if (!state.soundOn) return;
      try {
        if (!this.ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          this.ctx = new AC();
        }
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      } catch (_) { /* audio is optional */ }
    },
    tone(freq, delay = 0, duration = 0.12, type = 'sine', volume = 0.04, endFreq = null) {
      if (!state.soundOn) return;
      this.init();
      const ctx = this.ctx;
      if (!ctx) return;
      try {
        const t0 = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t0);
        if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + duration);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.014);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + duration + 0.04);
      } catch (_) { /* ignore */ }
    },
    tick() { this.tone(540, 0, 0.05, 'triangle', 0.02); },
    good() { [523.25, 659.25, 783.99].forEach((f, i) => this.tone(f, i * 0.075, 0.22, 'triangle', 0.055)); },
    bad() { this.tone(170, 0, 0.2, 'sawtooth', 0.035, 95); },
    hint() { this.tone(880, 0, 0.16, 'sine', 0.04); this.tone(1174.66, 0.11, 0.24, 'sine', 0.035); },
    win() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, i * 0.11, 0.4, 'triangle', 0.055)); }
  };

  const ICON_VOLUME = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.6l4.4 3.6V5.9L7.6 9.5H4zm11.2-.6a4.2 4.2 0 010 6m2.2-8.4a7.4 7.4 0 010 10.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_MUTED = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.6l4.4 3.6V5.9L7.6 9.5H4zm11 1l5 5m0-5l-5 5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function updateSoundButton() {
    els.soundBtn.innerHTML = state.soundOn ? ICON_VOLUME : ICON_MUTED;
    els.soundBtn.classList.toggle('is-muted', !state.soundOn);
    const label = state.soundOn ? 'Mute sound' : 'Unmute sound';
    els.soundBtn.setAttribute('aria-label', label);
    els.soundBtn.title = label;
  }

  /* ---------------- Timer ---------------- */
  function elapsedMs() {
    return state.caseElapsed + (state.timerRunning ? performance.now() - state.timerStart : 0);
  }
  function startTimer() {
    if (!state.timerRunning) { state.timerStart = performance.now(); state.timerRunning = true; }
  }
  function pauseTimer() {
    if (state.timerRunning) { state.caseElapsed += performance.now() - state.timerStart; state.timerRunning = false; }
  }
  function resumeTimer() {
    if (state.phase === 'playing' && !state.helpOpen) startTimer();
  }

  /* ---------------- Rendering: chrome ---------------- */
  function buildTrack() {
    els.caseTrack.innerHTML = CASES.map((c, i) =>
      `<li class="case-step" data-step="${i}"><i>${i + 1}</i><b>${c.label}</b></li>`).join('');
    stepEls = [...els.caseTrack.querySelectorAll('.case-step')];
  }

  function updateTrack() {
    stepEls.forEach((el, i) => {
      const done = i < state.caseIndex || (state.phase === 'final' && i === state.caseIndex);
      const active = i === state.caseIndex && !done;
      el.classList.toggle('is-done', done);
      el.classList.toggle('is-active', active);
    });
  }

  function updateHUD() {
    els.scoreValue.textContent = state.score.toLocaleString('en-US');
    els.timeValue.textContent = fmtTime(state.phase === 'intro' ? 0 : elapsedMs());
    els.streakValue.textContent = `×${Math.min(state.streak, 3)}`;
    els.streakChip.classList.toggle('is-hot', state.streak >= 2);
    els.hintCount.textContent = String(state.hintsLeft);
    const lensDisabled = state.phase !== 'playing' || state.helpOpen || state.hintsLeft <= 0;
    els.hintBtn.disabled = lensDisabled;
    els.hintBtn.classList.toggle('is-locked', state.hintsLeft <= 0);
    if (state.phase !== 'intro') els.timeValue.textContent = fmtTime(elapsedMs());
  }

  function updateTimerDisplay() {
    if (state.phase === 'intro') { els.timeValue.textContent = '0:00'; return; }
    els.timeValue.textContent = fmtTime(elapsedMs());
  }

  function announce(message) { els.liveRegion.textContent = message; }

  function showToast(message, kind = '', duration = 2300) {
    clearTimeout(toastTimer);
    els.mapToast.textContent = message;
    els.mapToast.className = `map-toast is-show${kind ? ' is-' + kind : ''}`;
    toastTimer = window.setTimeout(() => els.mapToast.classList.remove('is-show'), duration);
  }

  /* ---------------- Case UI ---------------- */
  function shuffled(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function setupCase(index) {
    const c = CASES[index];
    state.caseIndex = index;
    state.order = shuffled(c.details).map(d => ({ ...d, found: false }));
    state.selected = 0;
    state.found = 0;
    state.caseScore = 0;
    state.wrongs = 0;
    state.hintsLeft = HINTS_PER_CASE;
    state.streak = 0;
    state.caseElapsed = 0;
    state.timerStart = 0;
    state.timerRunning = false;

    els.app.dataset.period = c.period;
    els.app.dataset.state = 'playing';
    els.caseKicker.textContent = `${c.edition} · ${c.label}`;
    els.caseTitle.textContent = c.title;
    els.caseStamp.textContent = c.clock;
    els.caseBrief.textContent = c.brief;
    els.resultOverlay.hidden = true;

    els.progressTrack.innerHTML = state.order.map(() => '<span class="progress-seg"></span>').join('');
    segEls = [...els.progressTrack.querySelectorAll('.progress-seg')];

    els.clueList.innerHTML = state.order.map((item, i) => `
      <button type="button" class="clue-item" data-clue-index="${i}" data-clue="${item.id}" aria-pressed="false">
        <span class="clue-num"><span>${i + 1}</span></span>
        <span class="clue-text">${item.clue}</span>
        <span class="clue-check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.6 4.6L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
      </button>`).join('');
    clueEls = [...els.clueList.querySelectorAll('.clue-item')];
    clueEls.forEach((el, i) => el.addEventListener('click', () => selectClue(i)));

    // Reset every hotspot for the new edition.
    clearHint();
    if (fxLayer) fxLayer.innerHTML = '';
    detailGroups.forEach(g => {
      g.classList.remove('is-found', 'is-wrong');
      g.setAttribute('tabindex', '0');
      g.removeAttribute('aria-disabled');
    });

    resetZoom();
    setSelected(0, { silent: true });
    updateProgress();
    updateTrack();
    updateHUD();
    updateSoundButton();
    els.mapLoading.classList.add('is-hidden');
    announce(`${c.title}. ${state.order.length} clues ready.`);
  }

  function startCase(index) {
    setupCase(index);
    state.phase = 'playing';
    els.app.dataset.state = 'playing';
    startTimer();
    updateHUD();
  }

  function updateProgress() {
    segEls.forEach((seg, i) => seg.classList.toggle('is-found', Boolean(state.order[i]?.found)));
    els.foundLabel.textContent = `${state.found} of ${state.order.length} details found`;
  }

  function unfoundIndices() {
    return state.order.map((item, i) => item.found ? -1 : i).filter(i => i >= 0);
  }

  function setSelected(index, { silent = false } = {}) {
    const item = state.order[index];
    if (!item || item.found) return;
    const changed = index !== state.selected;
    state.selected = index;
    clueEls.forEach((el, i) => {
      const sel = i === index;
      el.classList.toggle('is-selected', sel);
      el.setAttribute('aria-pressed', sel ? 'true' : 'false');
    });
    const open = unfoundIndices();
    els.mobileClueCount.textContent = `Clue ${index + 1} of ${state.order.length}`;
    els.prevClue.disabled = open.length <= 1;
    els.nextClue.disabled = open.length <= 1;
    if (changed && !silent) {
      sound.tick();
      announce(state.order[index].clue);
    }
  }

  function selectClue(index) {
    if (state.phase !== 'playing' || state.helpOpen) return;
    const item = state.order[index];
    if (!item || item.found || index === state.selected) return;
    clearHint();
    setSelected(index);
  }

  function stepClue(dir) {
    if (state.phase !== 'playing' || state.helpOpen) return;
    const open = unfoundIndices();
    if (open.length <= 1) return;
    const pos = open.indexOf(state.selected);
    const next = open[(pos + dir + open.length) % open.length];
    clearHint();
    setSelected(next);
  }

  /* ---------------- Map FX ---------------- */
  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function clearHint() {
    clearTimeout(hintTimer);
    if (fxLayer) fxLayer.querySelectorAll('.hint-group').forEach(g => g.remove());
  }

  function addFoundMarker(pos) {
    const g = svgEl('g', { class: 'found-marker' });
    g.append(svgEl('circle', { class: 'found-ring', cx: pos.x, cy: pos.y, r: pos.r + 8 }));
    const bx = pos.x + (pos.r + 8) * 0.74;
    const by = pos.y - (pos.r + 8) * 0.74;
    const badge = svgEl('g', { class: 'found-badge' });
    badge.append(svgEl('circle', { cx: bx, cy: by, r: 14, fill: '#5c9070', stroke: '#fbf3e2', 'stroke-width': 3 }));
    badge.append(svgEl('path', { d: `M ${bx - 6} ${by} l 4.2 4.4 l 8 -8.8`, fill: 'none', stroke: '#fff', 'stroke-width': 3.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    g.append(badge);
    fxLayer.append(g);
  }

  function addFloatScore(pos, text, bad = false) {
    const t = svgEl('text', { class: `float-score${bad ? ' is-bad' : ''}`, x: clamp(pos.x, 55, 945), y: clamp(pos.y - pos.r * 0.25, 60, 940) });
    t.textContent = text;
    fxLayer.append(t);
    window.setTimeout(() => t.remove(), 1150);
  }

  function showHint() {
    if (state.phase !== 'playing' || state.helpOpen || state.hintsLeft <= 0) return;
    const item = state.order[state.selected];
    const pos = item && detailPos[item.id];
    if (!pos) return;

    clearHint();
    state.hintsLeft -= 1;
    const cost = Math.min(HINT_COST, state.score);
    state.score -= cost;
    updateHUD();

    const r = Math.max(60, pos.r + 18);
    const g = svgEl('g', { class: 'hint-group' });
    g.append(svgEl('circle', { class: 'hint-ring', cx: pos.x, cy: pos.y, r }));
    const label = svgEl('text', { class: 'hint-label', x: clamp(pos.x, 74, 926), y: pos.y - r - 12 < 26 ? pos.y + r + 24 : pos.y - r - 12, 'text-anchor': 'middle' });
    label.textContent = 'LOOK HERE';
    g.append(label);
    fxLayer.append(g);
    hintTimer = window.setTimeout(clearHint, 3600);

    showToast(`Spirit Lens: −${cost} · Check the highlighted area.`, '', 2400);
    announce(`Spirit Lens points to ${item.name}.`);
    sound.hint();
  }

  /* ---------------- Game actions ---------------- */
  function handleDetail(detailId) {
    if (state.phase !== 'playing' || state.helpOpen) return;
    const group = detailGroups.find(g => g.dataset.detail === detailId);
    const pos = detailPos[detailId];
    if (!group || !pos) return;

    const index = state.order.findIndex(item => item.id === detailId);
    if (index >= 0 && !state.order[index].found) {
      // Correct find
      const item = state.order[index];
      item.found = true;
      state.found += 1;
      state.streak += 1;
      const streakBonus = Math.min(state.streak, 3) * STREAK_BONUS;
      const points = FOUND_POINTS + streakBonus;
      state.caseScore += points;
      state.score += points;

      clueEls[index].classList.add('is-found');
      clueEls[index].classList.remove('is-selected');
      clueEls[index].setAttribute('aria-pressed', 'false');
      group.classList.add('is-found');
      group.setAttribute('tabindex', '-1');
      group.setAttribute('aria-disabled', 'true');

      clearHint();
      addFoundMarker(pos);
      addFloatScore(pos, `+${points}`);
      showToast(`+${points} · ${item.name}`, 'good', 2300);
      sound.good();
      announce(`Found: ${item.name}. Plus ${points} points.`);
      updateProgress();

      const remaining = unfoundIndices();
      if (remaining.length > 0) {
        const nextIdx = remaining.find(i => i > index) ?? remaining[0];
        state.selected = nextIdx;
        setSelected(nextIdx, { silent: true });
        els.prevClue.disabled = remaining.length <= 1;
        els.nextClue.disabled = remaining.length <= 1;
      }
      updateHUD();

      if (remaining.length === 0) {
        state.phase = 'transition';
        pauseTimer();
        updateHUD();
        window.setTimeout(finishCase, 760);
      }
      return;
    }

    // Wrong detail (belongs to another edition)
    const penalty = Math.min(WRONG_PENALTY, state.score);
    state.score -= penalty;
    state.caseScore -= penalty;
    state.streak = 0;
    state.wrongs += 1;
    group.classList.remove('is-wrong');
    // restart the flash animation
    void group.getBoundingClientRect();
    group.classList.add('is-wrong');
    window.setTimeout(() => group.classList.remove('is-wrong'), 480);
    addFloatScore(pos, penalty > 0 ? `−${penalty}` : '×', true);
    showToast(`Not that one — that detail looks perfectly ordinary.${penalty > 0 ? ` −${penalty}` : ''}`, 'bad', 2200);
    sound.bad();
    announce(`Wrong detail.${penalty > 0 ? ` Minus ${penalty} points.` : ''}`);
    updateHUD();
  }

  function finishCase() {
    const c = CASES[state.caseIndex];
    const elapsed = elapsedMs();
    const timeBonus = Math.max(0, TIME_BONUS - Math.floor(elapsed / 1000) * 2);
    const lensBonus = state.hintsLeft * UNUSED_LENS_BONUS;
    const total = Math.max(0, state.caseScore + timeBonus + lensBonus);
    state.score += timeBonus + lensBonus;
    const result = {
      caseIndex: state.caseIndex, title: c.title, elapsed, timeBonus, lensBonus, lensLeft: state.hintsLeft,
      wrongs: state.wrongs, base: state.caseScore, total
    };
    state.results.push(result);
    const isFinal = state.caseIndex === CASES.length - 1;
    state.phase = isFinal ? 'final' : 'result';
    els.app.dataset.state = state.phase;
    updateHUD();
    updateTrack();
    sound.win();
    showResult(result, isFinal);
  }

  function ratingFor(score) {
    if (score >= 3900) return { name: 'Master Surveyor', line: 'The map has met its match.' };
    if (score >= 3100) return { name: 'Sharp Eye', line: 'Port Meridian sleeps a little easier tonight.' };
    return { name: 'Detail Rookie', line: 'Every odd detail is back in its place — that is what counts.' };
  }

  function showResult(result, isFinal) {
    if (isFinal) {
      const totalMs = state.results.reduce((sum, r) => sum + r.elapsed, 0);
      const rating = ratingFor(state.score);
      els.resultStamp.textContent = 'Filed';
      els.resultKicker.textContent = 'Investigation complete';
      els.resultTitle.textContent = 'A sharp eye, Detail Officer.';
      els.resultSub.textContent = `Three editions, twelve odd details, one very sharp eye. Rated “${rating.name}” — ${rating.line}`;
      els.resultStats.innerHTML = `
        <div class="result-stat"><span>Final score</span><b>${state.score.toLocaleString('en-US')}</b><small>best possible 4,710</small></div>
        <div class="result-stat"><span>Total time</span><b>${fmtTime(totalMs)}</b><small>across three editions</small></div>
        <div class="result-stat"><span>Rating</span><b style="font-size:1.12rem;line-height:1.15">${rating.name}</b><small>12 / 12 details found</small></div>`;
      els.resultPrimary.textContent = 'Play again';
      els.resultSecondary.hidden = false;
      els.resultSecondary.textContent = 'Keep exploring';
    } else {
      const next = CASES[state.caseIndex + 1];
      els.resultStamp.textContent = 'Closed';
      els.resultKicker.textContent = `${CASES[state.caseIndex].edition} complete`;
      els.resultTitle.textContent = 'Extra! Extra! Case closed!';
      els.resultSub.textContent = `${CASES[state.caseIndex].title} is signed off and ready for the presses. Next up: ${next.title}.`;
      els.resultStats.innerHTML = `
        <div class="result-stat"><span>Edition score</span><b>+${result.total.toLocaleString('en-US')}</b><small>finds ${result.base >= 0 ? '+' : '−'}${Math.abs(result.base)} · bonus +${result.timeBonus + result.lensBonus}</small></div>
        <div class="result-stat"><span>Time</span><b>${fmtTime(result.elapsed)}</b><small>${result.wrongs === 0 ? 'no wrong guesses' : `${result.wrongs} wrong guess${result.wrongs === 1 ? '' : 'es'}`}</small></div>
        <div class="result-stat"><span>Details</span><b>4 / 4</b><small>Spirit Lens left ×${result.lensLeft}</small></div>`;
      els.resultPrimary.textContent = `Next: ${next.label}`;
      els.resultSecondary.hidden = true;
    }
    els.resultOverlay.hidden = false;
    window.setTimeout(() => els.resultPrimary.focus({ preventScroll: true }), 60);
    announce(`${isFinal ? 'Investigation complete.' : 'Edition complete.'} Score ${state.score}.`);
  }

  function nextFromResult() {
    const wasFinal = state.phase === 'final';
    els.resultOverlay.hidden = true;
    els.resultPrimary.blur();
    if (wasFinal) {
      // Play again
      state.score = 0;
      state.results = [];
      state.phase = 'playing';
      startCase(0);
    } else {
      startCase(state.caseIndex + 1);
    }
    sound.tick();
  }

  function beginFromIntro() {
    if (!state.ready) return;
    sound.init();
    state.score = 0;
    state.results = [];
    els.introOverlay.classList.add('is-leaving');
    window.setTimeout(() => {
      els.introOverlay.hidden = true;
      els.introOverlay.classList.remove('is-open', 'is-leaving');
    }, 380);
    startCase(0);
  }

  /* ---------------- Help overlay ---------------- */
  function openHelp() {
    if (!els.helpOverlay.hidden || state.helpOpen || !els.resultOverlay.hidden) return;
    if (!['playing', 'final'].includes(state.phase)) return;
    state.helpOpen = true;
    state.lastFocus = document.activeElement;
    pauseTimer();
    updateHUD();
    els.helpOverlay.hidden = false;
    window.setTimeout(() => els.helpClose.focus({ preventScroll: true }), 30);
  }

  function closeHelp() {
    if (els.helpOverlay.hidden) return;
    els.helpOverlay.hidden = true;
    state.helpOpen = false;
    resumeTimer();
    updateHUD();
    if (state.lastFocus && typeof state.lastFocus.focus === 'function') {
      try { state.lastFocus.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
    }
    state.lastFocus = null;
  }

  function restartFromHelp() {
    els.helpOverlay.hidden = true;
    state.helpOpen = false;
    sound.tick();
    state.score = 0;
    state.results = [];
    state.phase = 'playing';
    startCase(0);
  }

  /* ---------------- Map zoom & pan ---------------- */
  function applyView() {
    if (!svg) return;
    view.x = clamp(view.x, 0, 1000 - view.w);
    view.y = clamp(view.y, 0, 1000 - view.w);
    svg.setAttribute('viewBox', `${view.x.toFixed(2)} ${view.y.toFixed(2)} ${view.w.toFixed(2)} ${view.w.toFixed(2)}`);
    const z = 1000 / view.w;
    els.zoomIn.disabled = z >= 2.72;
    els.zoomOut.disabled = z <= 1.02;
    els.zoomReset.disabled = z <= 1.02;
  }

  function resetZoom() {
    view.x = 0; view.y = 0; view.w = 1000;
    applyView();
  }

  function zoomAround(clientX, clientY, factor) {
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const fx = clamp((clientX - rect.left) / rect.width, 0, 1);
    const fy = clamp((clientY - rect.top) / rect.height, 0, 1);
    const newW = clamp(view.w * factor, MAX_ZOOM, 1000);
    if (Math.abs(newW - view.w) < 0.01) return;
    const px = view.x + fx * view.w;
    const py = view.y + fy * view.w;
    view.x = clamp(px - fx * newW, 0, 1000 - newW);
    view.y = clamp(py - fy * newW, 0, 1000 - newW);
    view.w = newW;
    applyView();
  }

  function centerOfMap() {
    const rect = svg.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  function pointerDistance() {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  }

  function bindMapInteractions() {
    els.zoomIn.addEventListener('click', () => { const c = centerOfMap(); zoomAround(c.x, c.y, 0.8); sound.tick(); });
    els.zoomOut.addEventListener('click', () => { const c = centerOfMap(); zoomAround(c.x, c.y, 1.25); sound.tick(); });
    els.zoomReset.addEventListener('click', () => { resetZoom(); sound.tick(); });

    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = Math.exp(clamp(e.deltaY, -120, 120) * 0.0016);
      zoomAround(e.clientX, e.clientY, factor);
    }, { passive: false });

    svg.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        drag = { x: e.clientX, y: e.clientY, moved: false, view: { ...view } };
        pinch = null;
      } else if (pointers.size === 2) {
        drag = null;
        const rect = svg.getBoundingClientRect();
        const pts = [...pointers.values()];
        const mx = (pts[0].x + pts[1].x) / 2;
        const my = (pts[0].y + pts[1].y) / 2;
        pinch = {
          d0: pointerDistance(), w0: view.w, x0: view.x, y0: view.y,
          fx: clamp((mx - rect.left) / rect.width, 0, 1), fy: clamp((my - rect.top) / rect.height, 0, 1)
        };
        suppressClick = true;
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const rect = svg.getBoundingClientRect();
      if (pointers.size === 2 && pinch) {
        const newW = clamp(pinch.w0 * (pinch.d0 / pointerDistance()), MAX_ZOOM, 1000);
        const px = pinch.x0 + pinch.fx * pinch.w0;
        const py = pinch.y0 + pinch.fy * pinch.w0;
        view.w = newW;
        view.x = clamp(px - pinch.fx * newW, 0, 1000 - newW);
        view.y = clamp(py - pinch.fy * newW, 0, 1000 - newW);
        applyView();
        return;
      }
      if (drag && pointers.size === 1 && view.w < 999.5) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) > 5) {
          drag.moved = true;
          svg.classList.add('is-panning');
        }
        if (drag.moved) {
          view.x = clamp(drag.view.x - (dx / rect.width) * drag.view.w, 0, 1000 - drag.view.w);
          view.y = clamp(drag.view.y - (dy / rect.height) * drag.view.w, 0, 1000 - drag.view.w);
          applyView();
        }
      }
    });

    const endPointer = (e) => {
      if (!pointers.has(e.pointerId)) return;
      const wasDrag = Boolean(drag && drag.moved);
      const wasPinch = pointers.size >= 2;
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 1) {
        const [remaining] = [...pointers.values()];
        drag = { x: remaining.x, y: remaining.y, moved: false, view: { ...view } };
        if (wasPinch) suppressPointerClick();
      } else if (pointers.size === 0) {
        svg.classList.remove('is-panning');
        drag = null;
        if (wasDrag || wasPinch) suppressPointerClick();
      }
    };
    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);

    // Capture click before any detail handler sees it.
    svg.addEventListener('click', (e) => {
      if (suppressClick) {
        e.preventDefault();
        e.stopPropagation();
        suppressClick = false;
        clearTimeout(suppressTimer);
      }
    }, true);
  }

  function suppressPointerClick() {
    suppressClick = true;
    clearTimeout(suppressTimer);
    suppressTimer = window.setTimeout(() => { suppressClick = false; }, 120);
  }

  /* ---------------- Load map ---------------- */
  async function loadMap() {
    try {
      const response = await fetch('map.svg', { cache: 'no-cache' });
      if (!response.ok) throw new Error(`Map HTTP ${response.status}`);
      const markup = await response.text();
      els.mapHost.innerHTML = markup;
      svg = els.mapHost.querySelector('svg');
      if (!svg) throw new Error('Map markup missing SVG');
      fxLayer = svg.querySelector('#fx-layer');
      detailGroups = [...svg.querySelectorAll('.detail')];
      detailPos = {};
      detailGroups.forEach(g => {
        const hit = g.querySelector('.hit');
        if (hit) {
          detailPos[g.dataset.detail] = {
            x: Number(hit.getAttribute('cx')), y: Number(hit.getAttribute('cy')), r: Number(hit.getAttribute('r'))
          };
        }
        g.addEventListener('click', (e) => {
          e.stopPropagation();
          handleDetail(g.dataset.detail);
        });
        g.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            handleDetail(g.dataset.detail);
          }
        });
      });

      bindMapInteractions();
      applyView();
      state.ready = true;
      els.startBtn.disabled = false;
      els.startLabel.textContent = 'Start';
      window.setTimeout(() => els.mapLoading.classList.add('is-hidden'), 180);
    } catch (err) {
      console.error(err);
      els.mapLoading.textContent = 'The map would not unfold. Refresh to try again.';
      els.startLabel.textContent = 'Map unavailable';
    }
  }

  /* ---------------- Init ---------------- */
  function init() {
    try {
      const saved = window.localStorage.getItem('detailmap-sound');
      if (saved === 'off') state.soundOn = false;
    } catch (_) { /* storage may be blocked */ }
    updateSoundButton();
    buildTrack();
    updateTrack();
    updateHUD();

    els.startBtn.addEventListener('click', beginFromIntro);
    els.soundBtn.addEventListener('click', () => {
      state.soundOn = !state.soundOn;
      updateSoundButton();
      try { window.localStorage.setItem('detailmap-sound', state.soundOn ? 'on' : 'off'); } catch (_) { /* ignore */ }
      if (state.soundOn) { sound.init(); sound.tick(); }
    });
    els.helpBtn.addEventListener('click', openHelp);
    els.helpClose.addEventListener('click', closeHelp);
    els.helpDone.addEventListener('click', closeHelp);
    els.restartLink.addEventListener('click', restartFromHelp);
    els.hintBtn.addEventListener('click', showHint);
    els.prevClue.addEventListener('click', () => stepClue(-1));
    els.nextClue.addEventListener('click', () => stepClue(1));
    els.resultPrimary.addEventListener('click', nextFromResult);
    els.resultSecondary.addEventListener('click', () => {
      els.resultOverlay.hidden = true;
      state.phase = 'final';
      els.app.dataset.state = 'final';
      updateHUD();
      updateTrack();
    });
    els.helpOverlay.addEventListener('click', (e) => { if (e.target === els.helpOverlay) closeHelp(); });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !els.helpOverlay.hidden) closeHelp();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) pauseTimer();
      else resumeTimer();
    });
    window.setInterval(updateTimerDisplay, 200);

    // Detail Map test / debug hook (read-only state snapshot + actions for automated checks).
    window.__detailMap = {
      state: () => JSON.parse(JSON.stringify({
        phase: state.phase, caseIndex: state.caseIndex, score: state.score, found: state.found, streak: state.streak,
        hintsLeft: state.hintsLeft, selected: state.selected, order: state.order.map(o => ({ id: o.id, found: o.found })),
        results: state.results, elapsed: Math.round(elapsedMs())
      })),
      hint: () => showHint()
    };

    loadMap();
  }

  init();
})();
