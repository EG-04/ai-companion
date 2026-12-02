// Everything that DRAWS Wren and the game in 2D lives here, and nothing else does.
// main.js only calls the functions on the returned object, so a 3D version
// later just needs to provide the same functions (setEmotion, say, drawBoard, ...).

import { lookOffset } from '/shared/wren.js';

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- Wren's faces, one per emotion (see shared/wren.js for the list) ----
const E = 'class="inkf"', L = 'class="ink"';
// Eyes sit inside <g class="look"> so they can follow the mouse (see lookAt below).
const eyes = (dx = 0, dy = 0) => `<g class="look"><ellipse cx="${380 + dx}" cy="${186 + dy}" rx="4.2" ry="6" ${E}/><ellipse cx="${420 + dx}" cy="${186 + dy}" rx="4.2" ry="6" ${E}/><circle cx="${381.5 + dx}" cy="${183.5 + dy}" r="1.4" fill="#fff"/><circle cx="${421.5 + dx}" cy="${183.5 + dy}" r="1.4" fill="#fff"/></g>`;
const blush = '<ellipse cx="368" cy="202" rx="8" ry="4" fill="var(--pink)" opacity=".45"/><ellipse cx="432" cy="202" rx="8" ry="4" fill="var(--pink)" opacity=".45"/>';
const FACES = {
  neutral: eyes() + `<path d="M394 206 Q400 209 406 206" ${L}/>`,
  happy: `<path d="M372 189 Q380 178 388 189 M412 189 Q420 178 428 189" ${L}/><path d="M392 202 Q400 214 408 202Z" fill="#c4485c" ${L}/>` + blush,
  smug: `<path d="M372 184 L388 184 M412 184 L428 184" ${L}/><g class="look"><ellipse cx="381" cy="188" rx="4" ry="3" ${E}/><ellipse cx="421" cy="188" rx="4" ry="3" ${E}/></g><path d="M370 172 L386 170 M414 168 L430 174" ${L}/><path d="M392 207 Q402 210 410 200" ${L}/>`,
  pout: eyes(0, 1) + `<path d="M372 172 L388 177 M412 177 L428 172" ${L}/><path d="M395 208 Q400 203 405 208" ${L}/>` + blush,
  surprised: `<g class="look"><circle cx="380" cy="185" r="6.5" ${E}/><circle cx="420" cy="185" r="6.5" ${E}/><circle cx="382" cy="182" r="2" fill="#fff"/><circle cx="422" cy="182" r="2" fill="#fff"/></g><path d="M372 168 Q380 163 388 168 M412 168 Q420 163 428 168" ${L}/><ellipse cx="400" cy="207" rx="4" ry="5" ${L}/>`,
  thinking: eyes(3, -3) + `<path d="M374 170 L388 172 M412 168 Q420 165 428 169" ${L}/><path d="M394 207 L408 205" ${L}/>`,
  sad: eyes(0, 2) + `<path d="M372 174 L387 169 M413 169 L428 174" ${L}/><path d="M393 209 Q400 203 407 209" ${L}/>`,
};

const cellX = (i) => (i % 3) * 90 + 45;
const cellY = (i) => Math.floor(i / 3) * 90 + 45;

function inkPath(d, { color, width = 3.4, delay = 0 } = {}) {
  const el = document.createElementNS(SVG, 'path');
  el.setAttribute('d', d);
  el.setAttribute('pathLength', '1');
  el.setAttribute('vector-effect', 'non-scaling-stroke');
  el.setAttribute('class', 'ink mark');
  el.style.strokeWidth = width;
  if (color) el.style.stroke = color;
  el.style.animationDelay = `${delay}s`;
  return el;
}

export function createRenderer2D() {
  let shown = Array(9).fill(''); // what is currently drawn on the board
  // Typing: the bubble shows typingText.slice(0, typed) and adds one letter every 24 ms.
  // While a line streams in, typingText keeps getting longer and the typing just keeps going.
  let typingText = '';
  let typed = 0;
  let typingTimer = 0;
  let streaming = false;
  function typeOut(text, carryOn) {
    const el = $('bubble');
    el.classList.add('on');
    clearTimeout(typingTimer);
    if (!carryOn || !text.startsWith(typingText.slice(0, typed))) typed = 0;
    typingText = text;
    if (reduceMotion) { typed = text.length; el.textContent = text; return; }
    const step = () => {
      typed = Math.min(typed + 1, typingText.length);
      el.textContent = typingText.slice(0, typed);
      if (typed < typingText.length) typingTimer = setTimeout(step, 24);
    };
    step();
  }
  let clickable = false;
  let onCell = () => {};
  let onPoke = () => {};
  let look = { x: 0, y: 0 }; // where the eyes point right now

  function applyLook() {
    for (const g of $('face').querySelectorAll('.look')) g.setAttribute('transform', `translate(${look.x.toFixed(2)} ${look.y.toFixed(2)})`);
  }

  // Eyes follow the mouse while it's over the picture.
  const svg = $('stage').querySelector('svg');
  $('stage').addEventListener('pointermove', (e) => {
    const ctm = svg.getScreenCTM();
    if (!ctm) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse()); // screen -> picture coordinates
    look = lookOffset(p.x - 400, p.y - 186); // 400,186 = between Wren's eyes
    applyLook();
  });
  $('stage').addEventListener('pointerleave', () => { look = { x: 0, y: 0 }; applyLook(); });

  // Clicking (poking) Wren.
  $('wren').addEventListener('click', () => onPoke());
  $('wren').addEventListener('animationend', (e) => { if (e.animationName === 'squish') $('wren').classList.remove('poked'); });

  $('cells').addEventListener('click', (e) => {
    const i = e.target.dataset?.i;
    if (i !== undefined && clickable) onCell(Number(i));
  });

  function renderCells() {
    $('cells').innerHTML = shown.map((v, i) =>
      `<rect class="cell${v || !clickable ? ' off' : ''}" data-i="${i}" x="${(i % 3) * 90 + 2}" y="${Math.floor(i / 3) * 90 + 2}" width="86" height="86"><title>Cell ${i + 1}</title></rect>`).join('');
  }

  function drawMark(i, mark) {
    const x = cellX(i), y = cellY(i);
    const g = document.createElementNS(SVG, 'g');
    if (mark === 'X') {
      g.append(inkPath(`M${x - 26} ${y - 26} L${x + 26} ${y + 26}`), inkPath(`M${x + 26} ${y - 26} L${x - 26} ${y + 26}`, { delay: 0.18 }));
    } else {
      g.append(inkPath(`M${x - 30} ${y} a30 30 0 1 0 60 0 a30 30 0 1 0 -60 0`, { color: 'var(--coatd)', width: 4 }));
    }
    $('marks').appendChild(g);
  }

  return {
    setEmotion(name) {
      $('face').innerHTML = FACES[name] ?? FACES.neutral;
      applyLook();
    },

    onWrenPoke(fn) {
      onPoke = fn;
    },

    /** A little squish when she's poked. */
    squish() {
      if (reduceMotion) return;
      const w = $('wren');
      w.classList.remove('poked');
      void w.getBBox(); // restart the animation
      w.classList.add('poked');
    },

    /** Show Wren's speech bubble, typed out letter by letter. */
    say(text, emotion) {
      if (emotion) this.setEmotion(emotion);
      typeOut(text, streaming); // if this line was being streamed in, carry on instead of starting over
      streaming = false;
    },

    /** Her line so far, while the AI is still writing it. Call again as it grows; finish with say(). */
    sayLive(text) {
      streaming = true;
      typeOut(text, true);
    },

    showThinking() {
      clearTimeout(typingTimer);
      typingText = '';
      typed = 0;
      streaming = false;
      this.setEmotion('thinking');
      const el = $('bubble');
      el.classList.add('on');
      el.innerHTML = '<span class="dots"><span>●</span><span>●</span><span>●</span></span>';
    },

    showPlayerLine(text) {
      const n = $('note');
      n.innerHTML = '<b>you:</b> ';
      n.append(text);
      n.classList.add('on');
    },

    hidePlayerLine() {
      $('note').classList.remove('on');
    },

    /** Bring the drawn board up to date. Only new marks are drawn (with the pencil animation). */
    drawBoard(board, result) {
      const cleared = shown.some((v, i) => v && !board[i]);
      if (cleared) { $('marks').innerHTML = ''; shown = Array(9).fill(''); }
      board.forEach((v, i) => { if (v && !shown[i]) drawMark(i, v); });
      shown = [...board];
      if (result?.line && !$('marks').querySelector('.winline')) {
        const [a, , c] = result.line;
        const line = inkPath(`M${cellX(a)} ${cellY(a)} L${cellX(c)} ${cellY(c)}`, { color: 'var(--pink)', width: 4, delay: 0.3 });
        line.classList.add('winline');
        $('marks').appendChild(line);
      }
      renderCells();
    },

    setBoardClickable(on) {
      clickable = on;
      renderCells();
    },

    onCellClick(fn) {
      onCell = fn;
    },

    setFriendship(value, max) {
      $('meter').textContent = '♥'.repeat(value) + '♡'.repeat(Math.max(0, max - value));
      $('meter').setAttribute('aria-label', `${value} of ${max}`);
    },

    hearts() {
      if (reduceMotion) return;
      const stage = $('stage');
      for (let k = 0; k < 3; k++) {
        const h = document.createElement('span');
        h.className = 'heart';
        h.textContent = '♥';
        h.style.left = `${44 + k * 5 + Math.random() * 4}%`;
        h.style.top = `${12 + Math.random() * 8}%`;
        h.style.animationDelay = `${k * 0.15}s`;
        stage.appendChild(h);
        setTimeout(() => h.remove(), 2000);
      }
    },

    /** 'none' = hidden, 'given' = pinwheel on the ground, 'used' = spinning and coloured in. */
    showGift(state) {
      $('gift').style.display = state === 'none' ? 'none' : '';
      $('gift').classList.toggle('lit', state === 'used');
    },

    setStatus(text) {
      $('status').textContent = text;
    },
  };
}
