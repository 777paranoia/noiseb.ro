const main = document.querySelector('main');
const nav = document.querySelector('nav');
const tabs = document.querySelectorAll('nav a');
const two = n => String(n).padStart(2, '0');
const duration = n => Math.floor(n / 60) + ':' + two(n % 60);

// Desktop zoom changes pixel density. Pinch zoom also moves the visible area.
const note = document.querySelector('.note');
const viewport = window.visualViewport;
let initialDensity = window.devicePixelRatio || 1;
try {
  // Reloading a zoomed tab should keep the same reference size.
  initialDensity = Number(sessionStorage.getItem('note-density')) || initialDensity;
  sessionStorage.setItem('note-density', initialDensity);
} catch {
  // Local files may have no storage access. Use the density at page load.
}

function pinNote() {
  const pinch = viewport?.scale || 1;
  const zoom = (window.devicePixelRatio || 1) / initialDensity * pinch;
  note.style.setProperty('--zoom', zoom);
  if (pinch !== 1) {
    note.style.left = (viewport.offsetLeft + viewport.width / 2) + 'px';
    note.style.setProperty('--viewport-bottom', (window.innerHeight - viewport.offsetTop - viewport.height) + 'px');
  } else {
    note.style.removeProperty('left');
    note.style.removeProperty('--viewport-bottom');
  }
}
window.addEventListener('resize', pinNote);
viewport?.addEventListener('resize', pinNote);
viewport?.addEventListener('scroll', pinNote);
pinNote();

// Measure the browser's actual fallback glyphs, including those in album names.
const offGrid = new Set();
function setLabel(element, text) {
  element.textContent = text;
  if (!offGrid.size || !Array.from(text).some(ch => offGrid.has(ch))) return;
  const parts = document.createDocumentFragment();
  for (const ch of text) {
    if (!offGrid.has(ch)) {
      parts.append(ch);
      continue;
    }
    const cell = document.createElement('span');
    cell.className = 'cell';
    cell.textContent = ch;
    parts.append(cell);
  }
  parts.normalize();
  element.replaceChildren(parts);
}

function checkPitch() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;white-space:pre;inset:0 auto auto 0';
  const letters = new Set('0123456789Stop / Open in player Unable to play' +
    document.body.textContent.replace(/\s/g, ' '));
  for (const ch of letters) {
    const sample = document.createElement('span');
    sample.textContent = ch.repeat(16);
    probe.append(sample);
  }
  document.body.append(probe);
  const width = probe.firstElementChild.getBoundingClientRect().width;
  for (const sample of probe.children) {
    if (Math.abs(sample.getBoundingClientRect().width - width) > 0.1) {
      offGrid.add(String.fromCodePoint(sample.textContent.codePointAt(0)));
    }
  }
  probe.remove();
  if (!width || !offGrid.size) return;
  document.body.style.setProperty('--pitch', width / 16 + 'px');
  for (const label of document.querySelectorAll('nav a, nav button, summary > span, .track-label > span, .track small')) {
    setLabel(label, label.textContent);
  }
}

function folder(parent, id, label, type, year) {
  const details = document.createElement('details');
  details.dataset.path = id;
  details.name = parent.dataset.path || 'root';
  const summary = document.createElement('summary');
  summary.className = type;
  if (year) {
    const date = document.createElement('span');
    date.className = 'date';
    setLabel(date, year + '  ');
    summary.append(date);
  }
  const name = document.createElement('span');
  setLabel(name, label);
  if (type === 'album') name.title = label;
  summary.append(name);
  details.append(summary);
  parent.append(details);
  return details;
}

// Keep a single media element for both manual play and shuffle.
const audio = new Audio();
let active = null;

function displayTime(row) {
  const slider = row.querySelector('input');
  const elapsed = duration(Math.floor(slider.valueAsNumber));
  const total = duration(Math.round(Number(slider.max)));
  row.classList.remove('failed');
  setLabel(row.querySelector('.elapsed'), active?.row === row || slider.valueAsNumber ? elapsed : '');
  setLabel(row.querySelector('.total'), total);
  slider.setAttribute('aria-valuetext', elapsed + ' of ' + total);
}

function setButton(row, action) {
  const button = row.querySelector('button');
  row.classList.toggle('playing', action === 'Stop');
  button.setAttribute('aria-label', action + ' ' + row.querySelector('.track-label').textContent);
}

function stopTrack() {
  if (!active) return;
  const {row, timer} = active;
  clearTimeout(timer);
  active = null;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  row.querySelector('input').value = '0';
  setButton(row, 'Play');
  displayTime(row);
}

const localRoot = location.protocol === 'file:' && media.localRoot;
const audioRoot = new URL(localRoot || media.audio, document.baseURI);
const coverRoot = new URL(localRoot || media.covers, document.baseURI);

function albumSource(root, folder, file) {
  const path = [folder, ...file.split('/')].filter(Boolean).map(encodeURIComponent).join('/');
  return new URL(path, root).href;
}

function playbackFailed(request, error) {
  // A late rejection from a previous play() must never stop a newer pick.
  if (!request || request !== active) return;
  const {row, retries} = request;
  stopTrack();
  row.classList.add('failed');
  const time = row.querySelector('.total');
  if (localRoot && media.player) {
    const link = document.createElement('a');
    link.href = media.player + '#/' + row.dataset.path;
    setLabel(link, 'Open in player');
    time.replaceChildren(link);
  } else {
    setLabel(time, 'Unable to play');
  }
  if (retries > 0 && error?.name !== 'NotAllowedError') shuffle(retries - 1);
}

function playTrack(row, retries = 0) {
  stopTrack();
  const request = {row, retries};
  active = request;
  setButton(row, 'Stop');
  displayTime(row);
  audio.src = row.dataset.src;
  audio.play().catch(error => playbackFailed(request, error));
  if (retries) request.timer = setTimeout(() => playbackFailed(request), 10000);
}

audio.addEventListener('loadedmetadata', () => {
  if (!active || !audio.readyState) return;
  const slider = active.row.querySelector('input');
  const start = slider.valueAsNumber;
  if (Number.isFinite(audio.duration) && audio.duration > 0) slider.max = audio.duration;
  if (start > 0 && start < audio.duration) audio.currentTime = start;
  displayTime(active.row);
});
audio.addEventListener('playing', () => clearTimeout(active?.timer));
audio.addEventListener('timeupdate', () => {
  if (!active || !audio.readyState || audio.seeking) return;
  active.row.querySelector('input').value = audio.currentTime;
  displayTime(active.row);
});
audio.addEventListener('ended', () => {
  if (audio.ended) stopTrack();
});
audio.addEventListener('error', () => {
  if (audio.error) playbackFailed(active, audio.error);
});

function addTracks(parent, path, album) {
  album.tracks.forEach(({file, seconds, title}, i) => {
    title ??= file.split('/').pop().replace(/^(?:.*? - )?\d+\s+(?:- )?/, '').replace(/\.(?:m4a|mp3)$/i, '');
    const row = document.createElement('div');
    row.className = 'track';
    row.dataset.path = path + '/' + (i + 1);
    row.dataset.src = albumSource(audioRoot, album.folder, file);
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'play-' + row.dataset.path.replaceAll('/', '-');
    const label = document.createElement('label');
    label.className = 'track-label';
    label.htmlFor = button.id;
    const number = document.createElement('span');
    number.className = 'number';
    setLabel(number, two(i + 1) + ' ');
    const name = document.createElement('span');
    setLabel(name, title.normalize('NFC'));
    name.title = name.textContent;
    label.append(number, name);
    button.addEventListener('click', () => {
      if (active?.row === row) stopTrack();
      else playTrack(row);
    });
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = seconds;
    slider.step = '0.1';
    slider.value = '0';
    slider.setAttribute('aria-label', 'Seek ' + label.textContent);
    slider.addEventListener('input', () => {
      if (active?.row === row && audio.readyState) audio.currentTime = slider.valueAsNumber;
      displayTime(row);
    });
    const elapsed = document.createElement('small');
    elapsed.className = 'elapsed';
    const total = document.createElement('small');
    total.className = 'total';
    const timeline = document.createElement('div');
    timeline.className = 'timeline';
    timeline.append(elapsed, button, slider, total);
    row.append(label, timeline);
    setButton(row, 'Play');
    displayTime(row);
    parent.append(row);
  });
}

function addAlbum(parent, artist, album) {
  const path = artist.path + '/' + album.id;
  const record = folder(parent, path, artist.name + ' - ' + album.name, 'album', album.year);
  const tracks = document.createElement('div');
  tracks.className = 'tracks';
  if (album.cover) {
    const url = albumSource(coverRoot, album.folder, album.cover);
    tracks.style.setProperty('--cover', `url("${url}")`);
  }
  addTracks(tracks, path, album);
  record.append(tracks);
}

function buildTree(byYear) {
  const tree = document.createElement('div');
  tree.className = 'tree';
  const years = new Map();
  collection.forEach((wave, i) => {
    const id = 'wave/' + (i + 1);
    let root;
    for (const group of wave.regions || [wave]) {
      const records = group.artists.flatMap(artist =>
        artist.albums.filter(album => album.tracks.length).map(album => ({artist, album}))
      );
      if (!records.length) continue;
      if (!byYear && !root) root = folder(tree, id, wave.name, 'wave');
      const branch = !byYear && wave.regions
        ? folder(root, id + '/' + group.name, group.name, 'region')
        : root;
      const parts = new Map();
      if (!byYear) {
        for (const {artist: {part}} of records) {
          if (part && !parts.has(part)) {
            parts.set(part, folder(branch, branch.dataset.path + '/' + part, part, 'part'));
          }
        }
      }
      records.sort((a, b) => (a.album.year || 9999) - (b.album.year || 9999));
      for (const {artist, album} of records) {
        if (!byYear) {
          addAlbum(parts.get(artist.part) || branch, artist, album);
          continue;
        }
        const year = album.year || 'Undated';
        if (!years.has(year)) years.set(year, []);
        years.get(year).push({artist, album});
      }
    }
  });
  for (const year of Array.from(years.keys()).sort()) {
    const root = folder(tree, 'year/' + year, year, 'year');
    for (const {artist, album} of years.get(year)) addAlbum(root, artist, album);
  }
  return tree;
}

function closeFolder(node) {
  if (active && node.contains(active.row)) stopTrack();
  for (const child of node.querySelectorAll('details[open]')) child.open = false;
  node.open = false;
}

function collapseTree() {
  const root = main.querySelector('details[open]');
  if (root) closeFolder(root);
}

function openFolder(node) {
  for (const sibling of node.parentElement.children) {
    if (sibling !== node && sibling.open) closeFolder(sibling);
  }
  node.open = true;
}

// Keep a single open path, including for browsers without named details groups.
main.addEventListener('click', event => {
  const summary = event.target.closest('summary');
  if (!summary) return;
  event.preventDefault();
  const node = summary.parentElement;
  if (node.open) closeFolder(node);
  else openFolder(node);
  if (summary.getBoundingClientRect().top < nav.getBoundingClientRect().bottom) summary.scrollIntoView({block: 'start'});
});

main.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const summary = event.target.closest('summary');
  if (!summary) return;
  const node = summary.parentElement;
  if (event.key === 'ArrowLeft') {
    if (node.open) closeFolder(node);
    else node.parentElement.closest('details')?.firstElementChild.focus();
  } else if (event.key === 'ArrowRight') {
    if (!node.open) openFolder(node);
    else (node.querySelector('details')?.firstElementChild || node.querySelector('button'))?.focus();
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    const rows = Array.from(main.querySelectorAll('summary')).filter(el => el.getClientRects().length);
    rows[rows.indexOf(summary) + (event.key === 'ArrowUp' ? -1 : 1)]?.focus();
  } else return;
  event.preventDefault();
});

function showInTree(target, focus = true) {
  for (let node = target.closest('details'); node; node = node.parentElement.closest('details')) openFolder(node);
  if (focus) target.querySelector('summary, button')?.focus({preventScroll: true});
  target.scrollIntoView({block: 'center'});
}

function shuffle(retries = 2) {
  // The current view contains every track, including those in closed folders.
  const tracks = main.querySelectorAll('.track:not(.playing, .failed)');
  if (!tracks.length) return;
  const row = tracks[Math.floor(Math.random() * tracks.length)];
  row.querySelector('input').value = '0';
  playTrack(row, retries);
  showInTree(row, false);
}

document.querySelector('#shuffle').addEventListener('click', () => shuffle());

// Resolve previous folder URLs, including both former regional Fifth Era lists.
function reveal(parts) {
  if (!parts.length || !parts.every(part => /^\d+$/.test(part))) return;
  if (parts[0] === '15') {
    parts[0] = '14';
    if (parts[1]) parts[1] = String(Number(parts[1]) + 1);
  } else if (parts[0] === '13' && ['9', '10'].includes(parts[1])) {
    parts.splice(0, 2, '14', parts[1] === '9' ? '11' : '12');
  }
  const path = parts.join('/');
  let target = main.querySelector('[data-path="' + path + '"]');
  if (!target && parts.length <= 2) {
    target = main.querySelector('[data-path^="' + path + '/"]');
    if (parts.length === 1) target = target?.parentElement;
  }
  if (target) showInTree(target);
}

const trees = new Map();
function browse() {
  const parts = location.hash.slice(1).split('/').filter(Boolean);
  const byYear = parts[0] === 'year';
  if (byYear) parts.shift();
  tabs.forEach((tab, i) => {
    if (i === Number(byYear)) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });
  if (!trees.has(byYear)) trees.set(byYear, buildTree(byYear));
  collapseTree();
  main.replaceChildren(trees.get(byYear));
  reveal(parts);
}

// Selecting the current view again also closes the entire branch.
tabs.forEach(tab => tab.addEventListener('click', collapseTree));
window.addEventListener('hashchange', browse);
browse();
if (document.fonts) document.fonts.ready.then(checkPitch);
else checkPitch();
