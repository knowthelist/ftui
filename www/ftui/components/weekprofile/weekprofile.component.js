/*
* Weekprofile component for FTUI version 3
*
* Shows and edits heating schedules of the FHEM module "weekprofile"
*
* <ftui-weekprofile device="heating" profiles="Normal:Kitchen,Holiday:Kitchen" heading="Kitchen"
*   [topic]="heating:active_topic"></ftui-weekprofile>
*
* device     name of the weekprofile device
* profiles   one or more profiles, "topic:name" or just "name"; more than one gives a choice
* labels     names for this choice, same order (default: the topics)
* heading    headline of the dialog (default: the profile)
* topic      active topic, its profile is preselected; references between profiles are resolved
* single     show the preselected profile only, without a choice
* target     thermostat(s), comma separated, which get the profile after saving
* message    replaces the text shown after saving
* min, max   temperature limits
* step       temperature step
* interval   smallest time step in minutes
* points     maximum number of switching points per day
* colors     colors of the temperatures, "temperature:color" like in the step() pipe, blended in between;
*            color names of the theme or CSS colors, e.g. "16:blue,19:green,21:orange,24:red"
* color      color name for the icon and the highlighted elements (default: primary)
* size       size of the icon, a number like for ftui-label or a CSS value
* width      width of the dialog
* height     height of the dialog (default: as needed)
* unit       unit behind the temperature
* readonly   show the schedule only, without the edit button
*
* An element inside, e.g. <ftui-icon name="calendar"></ftui-icon>, replaces the clock icon
*
* Under MIT License (http://www.opensource.org/licenses/mit-license.php)
*
* https://github.com/knowthelist/ftui
*/

import { FtuiElement } from '../element.component.js';
import { fhemService } from '../../modules/ftui/fhem.service.js';
import { getStylePropertyValue, isNumeric } from '../../modules/ftui/ftui.helper.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DRAG_STEP = 10;   // minutes while dragging, the time fields allow interval

const TEXTS = {
  en: {
    days: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'], locale: 'en-GB', end: '24 h',
    open: 'Open schedule', schedule: 'Schedule', close: 'Close', choice: 'Profile', edit: 'Edit', cancel: 'Cancel', save: 'Save',
    help: 'Tap a section, drag the borders', group: '+ Separate schedule for days', split: 'Split', remove: 'Remove',
    colder: 'Colder', warmer: 'Warmer', from: 'from', to: 'to', range: (a, b, t) => `${a} to ${b} ${t}`,
    alsoFor: t => `also used for ${t}`, active: t => `${t} is active`, loading: 'Loading …', loadError: 'Could not load the schedule: ',
    noAnswer: 'no answer from FHEM', incomplete: 'schedule is incomplete', noTime: 'A time is missing.',
    wrongStep: (t, n) => `${t}: only steps of ${n} minutes are possible.`, order: t => `${t}: times must be ascending.`,
    unchanged: 'Nothing changed, nothing sent.', saving: 'Saving …', saved: 'Saved in FHEM.', sent: d => `Saved in FHEM and sent to ${d}.`,
    notSent: 'Saved in FHEM, but not sent: ', notTaken: 'FHEM did not take over the schedule', notSaved: 'Not saved: ',
  },
  de: {
    days: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'], locale: 'de-DE', end: '24 Uhr',
    open: 'Zeitplan öffnen', schedule: 'Zeitplan', close: 'Schließen', choice: 'Profil', edit: 'Bearbeiten', cancel: 'Abbrechen', save: 'Speichern',
    help: 'Abschnitt antippen, Grenzen ziehen', group: '+ Eigener Plan für Tage', split: 'Teilen', remove: 'Entfernen',
    colder: 'Kälter', warmer: 'Wärmer', from: 'von', to: 'bis', range: (a, b, t) => `${a} bis ${b} Uhr ${t}`,
    alsoFor: t => `gilt auch für ${t}`, active: t => `aktiv ist gerade ${t}`, loading: 'Plan wird geladen …', loadError: 'Plan konnte nicht geladen werden: ',
    noAnswer: 'keine Antwort von FHEM', incomplete: 'Plan ist unvollständig', noTime: 'Eine Uhrzeit fehlt.',
    wrongStep: (t, n) => `${t}: Es gehen nur Schritte von ${n} Minuten.`, order: t => `${t}: Die Zeiten müssen aufsteigend sein.`,
    unchanged: 'Nichts geändert, nichts gesendet.', saving: 'Wird gespeichert …', saved: 'In FHEM gespeichert.', sent: d => `In FHEM gespeichert und an ${d} gesendet.`,
    notSent: 'In FHEM gespeichert, aber nicht gesendet: ', notTaken: 'FHEM hat den Plan nicht übernommen', notSaved: 'Nicht gespeichert: ',
  },
};
const language = () => (window.ftuiApp && window.ftuiApp.config.lang) || (navigator.language || 'en').split('-')[0];
const T = () => TEXTS[language()] || TEXTS.en;
const html = t => String(t).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const splitList = t => String(t).split(',').map(x => x.trim()).filter(Boolean);
const topicOf = p => p.includes(':') ? p.split(':')[0] : '';

const toMinutes = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const degrees = (t, unit = '°') => Number(t).toLocaleString(T().locale) + unit;
const sizes = [0.125, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 8, 10, 11, 12];   // same as ftui-label
const isBright = rgb => rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114 > 128;
const isEqual = (a, b) => a.time.join() === b.time.join() && a.temp.join() === b.temp.join();
const toTime = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const copyOf = t => ({ time: [...t.time], temp: [...t.temp] });

export class FtuiWeekprofile extends FtuiElement {
  constructor(properties) {
    super(Object.assign(FtuiWeekprofile.properties, properties));
    this.dialog = this.shadowRoot.querySelector('dialog');
    this.content = this.shadowRoot.querySelector('#content');
    this.status = this.shadowRoot.querySelector('#status');
    this.shadowRoot.querySelector('#open').addEventListener('click', () => this.open());
    this.dialog.addEventListener('click', e => this.onClick(e));
    this.dialog.addEventListener('change', e => this.onChange(e));
    this.dialog.addEventListener('pointerdown', e => this.onDrag(e));
  }

  template() {
    return `<style>
      :host { display: inline-block; --color-base: var(--primary-color); --color-contrast: var(--primary-contrast-color); }
      :host([readonly]) { pointer-events: auto !important; }
      :host([color]:not([color=""])) #open { color: var(--color-base); }
      button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; }
      button:focus-visible, input:focus-visible { outline: 2px solid var(--color-base); }
      #open { padding: 4px; display: block; }
      svg { width: 1.5em; height: 1.5em; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; display: block; }
      dialog { border: 0; border-radius: var(--weekprofile-border-radius, 20px); max-width: 95vw; max-height: 92vh; overflow: auto; box-sizing: border-box; padding: 18px;
        background: var(--weekprofile-background-color, var(--popup-background-color)); color: var(--text-color); font-size: 15px; }
      dialog::backdrop { background: rgba(0, 0, 0, .6); }
      h3 { margin: 0 0 2px; font-size: 17px; font-weight: 600; display: flex; justify-content: space-between; }
      small, #status { color: var(--weekprofile-muted-color, var(--text-color)); font-size: 13px; }
      #status.error { color: var(--danger-color); } #status { min-height: 1.4em; margin-top: 10px; }
      .selection { display: flex; gap: 5px; margin-top: 12px; } .selection button { flex: 1; padding: 8px; border-radius: 10px; background: var(--weekprofile-field-color, rgba(128, 128, 128, .2)); }
      .plan { display: grid; grid-template-columns: 28px 1fr; gap: 7px; align-items: center; margin: 14px 0; }
      .bar { display: flex; height: 26px; border-radius: 7px; overflow: hidden; color: #111; font-size: 12px; }
      .bar span { display: grid; place-items: center; min-width: 0; overflow: hidden; }
      .hours { display: flex; justify-content: space-between; grid-column: 2; font-size: 11px; color: var(--weekprofile-muted-color, var(--text-color)); }
      .group { background: var(--weekprofile-field-color, rgba(128, 128, 128, .2)); border-radius: 14px; padding: 12px; margin: 12px 0; }
      .days { display: flex; gap: 5px; margin-bottom: 10px; }
      .days button { flex: 1; padding: 7px 0; border-radius: 9px; background: var(--weekprofile-background-color, var(--popup-background-color)); }
      .days .on, .selection .on, .primary { background: var(--color-base); color: var(--color-contrast); }
      .scale { position: relative; padding-top: 34px; margin: 0 6px; }
      .scale .bar { height: 46px; border-radius: 10px; font-size: 14px; }
      .scale .bar button { min-width: 0; padding: 0; overflow: hidden; color: #111; }
      .scale .bar .on { box-shadow: inset 0 0 0 3px #111, inset 0 0 0 5px #fff; font-weight: 700; }
      .handle { position: absolute; top: 34px; width: 30px; height: 46px; margin-left: -15px; cursor: ew-resize; touch-action: none; display: grid; place-items: center; z-index: 1; }
      .handle.on { z-index: 2; }
      .handle i { width: 8px; height: 56px; border-radius: 4px; background: #fff; box-shadow: 0 0 0 2px #111; }
      .handle b { position: absolute; bottom: 52px; font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; }
      .handle.raised b { bottom: 66px; }
      .scale + .hours { margin: 8px 6px 0; }
      .fields { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-top: 12px; }
      .fields label { display: flex; align-items: center; gap: 6px; }
      .degrees { display: flex; align-items: center; gap: 8px; } .degrees b { min-width: 3.2em; text-align: center; font-size: 19px; }
      .degrees button { width: 42px; height: 42px; border-radius: 50%; background: var(--weekprofile-background-color, var(--popup-background-color)); font-size: 22px; line-height: 1; }
      input { font: inherit; color: inherit; background: var(--weekprofile-background-color, var(--popup-background-color)); border: 0; border-radius: 8px; padding: 7px; color-scheme: var(--weekprofile-color-scheme, var(--scheme, dark)); }
      .toolbar { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
      .toolbar button, .small { padding: 9px 14px; border-radius: 11px; background: var(--weekprofile-field-color, rgba(128, 128, 128, .2)); }
      .toolbar .primary { background: var(--color-base); } .small { background: var(--weekprofile-background-color, var(--popup-background-color)); }
      button:disabled { opacity: .45; cursor: default; }
      </style>
      <button id="open" aria-label="${T().open}" title="${T().schedule}"><slot><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></slot></button>
      <dialog><div id="content"></div><div id="status" role="status"></div></dialog>`;
  }

  static get properties() {
    return {
      device: '', profiles: '', labels: '', heading: '', topic: '', single: false, target: '', message: '',
      min: 5, max: 30, step: 0.5, interval: 5, points: 13,
      colors: '', color: '', size: '', width: '600px', height: '', unit: '°',
    };
  }

  static get observedAttributes() {
    return [...this.convertToAttributes(FtuiWeekprofile.properties), ...super.observedAttributes];
  }

  onAttributeChanged(name, newValue) {
    switch (name) {
      case 'width':
      case 'height':
        this.dialog.style[name] = newValue;
        break;
      case 'size':
        if (isNumeric(newValue)) {
          this.style.fontSize = (sizes[Number(newValue) + 4] || 1) + 'em';
        } else {
          this.style.fontSize = newValue;
        }
        break;
    }
  }

  /* Get the RGB values of a color name of the theme or a CSS color, null if it is unknown */
  resolveColor(color) {
    const probe = document.createElement('span');
    document.body.appendChild(probe);
    const inherited = getStylePropertyValue('--color-base', probe);
    probe.setAttribute('color', color);   // styles/colors.css sets --color-base for the names of the theme
    const base = getStylePropertyValue('--color-base', probe);
    probe.style.color = base && base !== inherited ? base : color;
    const rgb = probe.style.color ? getComputedStyle(probe).color.match(/[\d.]+/g).slice(0, 3).map(Number) : null;
    probe.remove();
    return rgb;
  }

  readColors() {
    this.scale = String(this.colors).split(/,(?![^(]*\))/).map(x => {
      const [, temp, color] = x.match(/^\s*(-?[\d.]+)\s*:\s*(.+?)\s*$/) || [];
      return { temp: Number(temp), rgb: color && this.resolveColor(color) };
    }).filter(x => x.rgb).sort((a, b) => a.temp - b.temp);
    const text = getComputedStyle(this.dialog).color.match(/[\d.]+/g).map(Number);
    this.dialog.style.setProperty('--scheme', isBright(text) ? 'dark' : 'light');
  }

  /* Background and text color for a temperature */
  colorOf(temp) {
    const t = Number(temp), last = this.scale.length - 1;
    if (last < 0) return `background:hsl(${Math.round(210 - Math.min(Math.max((t - 16) / 5, 0), 1) * 175)}, 75%, 66%)`;
    const next = this.scale.findIndex(x => x.temp >= t);
    const b = this.scale[next < 0 ? last : next], a = next > 0 ? this.scale[next - 1] : b;
    const part = a === b ? 0 : (t - a.temp) / (b.temp - a.temp);
    const rgb = a.rgb.map((x, i) => Math.round(x + (b.rgb[i] - x) * part));
    return `background:rgb(${rgb.join()});color:${isBright(rgb) ? '#111' : '#fff'}`;
  }

  async read(profile) {
    const response = await fhemService.sendCommand(`get ${this.device} profile_data ${profile}`);
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error(text.trim() || T().noAnswer); }
    const plan = {};
    DAYS.forEach(t => {
      const d = data[t];
      if (!d || !d.time || !d.time.length || d.time.length !== d.temp.length) throw new Error(`${T().incomplete} (${t})`);
      plan[t] = { time: d.time.map(String), temp: d.temp.map(x => Number(x).toFixed(1)) };
    });
    return plan;
  }

  setStatus(text, error = false) {
    this.status.textContent = text;
    this.status.classList.toggle('error', error);
  }

  /* Find the profile of the active topic: directly, or by a reference to one of the given profiles */
  async findActiveProfile() {
    const active = String(this.topic);
    if (!active) return '';
    const direct = this.choices.find(p => topicOf(p) === active);
    if (direct) return direct;
    const name = this.choices[0].split(':').pop();
    const target = (await (await fhemService.sendCommand(`get ${this.device} profile_references ${active}:${name}`)).text()).trim();
    return this.choices.includes(target) ? target : '';
  }

  async open() {
    this.choices = splitList(this.profiles);
    this.profile = this.choices[0] || '';
    this.active = '';
    this.plan = null;
    this.groups = null;
    this.content.innerHTML = '';
    this.readColors();
    this.setStatus(T().loading);
    this.dialog.showModal();
    try {
      this.active = await this.findActiveProfile();
    } catch (e) { /* continue without preselection */ }
    if (this.active) this.profile = this.active;
    await this.load();
  }

  async load() {
    const profile = this.profile;
    this.plan = null;
    this.content.innerHTML = this.header(true);
    this.setStatus(T().loading);
    try {
      const plan = await this.read(profile);
      if (profile !== this.profile) return;   // another one has been chosen meanwhile
      this.plan = plan;
      this.setStatus('');
      this.showPlan();
    } catch (e) {
      if (profile === this.profile) this.setStatus(T().loadError + e.message, true);
    }
  }

  header(withChoice = false) {
    const names = splitList(this.labels), name = p => names[this.choices.indexOf(p)] || topicOf(p) || p;
    const topic = topicOf(this.profile), active = String(this.topic);
    const suffix = !active || !topic || topic === active ? '' : ', ' + (this.active === this.profile ? T().alsoFor(active) : T().active(active));
    const selection = withChoice && !this.single && this.choices.length > 1
      ? `<div class="selection" role="group" aria-label="${T().choice}">${this.choices.map((p, i) => `<button data-action="profile" data-i="${i}" class="${p === this.profile ? 'on' : ''}" aria-pressed="${p === this.profile}">${html(name(p))}</button>`).join('')}</div>` : '';
    return `<h3>${html(this.heading || this.profile)}<button data-action="close" aria-label="${T().close}">✕</button></h3>
      <small>${T().schedule} ${html(name(this.profile) + suffix)}</small>${selection}`;
  }

  showPlan() {
    this.groups = null;
    this.content.innerHTML = this.header(true) + '<div class="plan">' + DAYS.map((t, n) => {
      let start = 0;
      return T().days[n] + '<div class="bar">' + this.plan[t].time.map((end, i) => {
        const duration = toMinutes(end) - start, temp = this.plan[t].temp[i];
        const title = T().range(toTime(start), end, degrees(temp, this.unit));
        start = toMinutes(end);
        return `<span style="flex:${duration} 0 0;${this.colorOf(temp)}" title="${title}">${duration >= 90 ? degrees(temp) : ''}</span>`;
      }).join('') + '</div>';
    }).join('') + '<div class="hours"><span>0</span><span>6</span><span>12</span><span>18</span><span>' + T().end + '</span></div></div>' +
      (this.readonly ? '' : '<div class="toolbar"><button data-action="edit" class="primary">' + T().edit + '</button></div>');
  }

  /* Days with the same schedule form a group */
  edit() {
    this.groups = [];
    DAYS.forEach(t => {
      const g = this.groups.find(x => isEqual(x, this.plan[t]));
      if (g) g.days.push(t); else this.groups.push({ ...copyOf(this.plan[t]), days: [t] });
    });
    this.select(0, this.warmest(this.groups[0]));
    this.showEditor();
  }

  warmest(g) {
    return g.temp.reduce((m, t, i) => Number(t) > Number(g.temp[m]) ? i : m, 0);
  }

  select(g, i) {
    this.selection = { g, i };
  }

  showEditor() {
    this.content.innerHTML = this.header() + `<small> · ${T().help}</small>` +
      this.groups.map((g, gi) => `<div class="group" data-g="${gi}">${this.groupHtml(g, gi)}</div>`).join('') +
      `<div class="toolbar"><button data-action="group"${this.groups.length > 6 ? ' disabled' : ''}>${T().group}</button><button data-action="cancel">${T().cancel}</button><button data-action="save" class="primary">${T().save}</button></div>`;
  }

  showGroup(gi) {
    this.content.querySelector(`.group[data-g="${gi}"]`).innerHTML = this.groupHtml(this.groups[gi], gi);
  }

  groupHtml(g, gi) {
    const w = this.selection.g === gi ? this.selection.i : -1, last = g.time.length - 1;
    let start = 0, position = -999, raised = false;
    const sections = g.time.map((end, i) => {
      const duration = toMinutes(end) - start, text = T().range(toTime(start), end, degrees(g.temp[i], this.unit));
      start = toMinutes(end);
      return `<button data-action="section" data-i="${i}" class="${i === w ? 'on' : ''}" style="flex:${duration} 0 0;${this.colorOf(g.temp[i])}" aria-label="${text}" title="${text}">${duration >= 120 ? degrees(g.temp[i]) : ''}</button>`;
    }).join('');
    const handles = g.time.slice(0, -1).map((t, i) => {
      raised = toMinutes(t) - position < 200 && !raised;   // raise labels which are close together
      position = toMinutes(t);
      return `<div class="handle${raised ? ' raised' : ''}${i === w || i === w - 1 ? ' on' : ''}" data-i="${i}" style="left:${position / 14.4}%"><i></i><b>${t}</b></div>`;
    }).join('');
    const fields = w < 0 ? '' : `<div class="fields">
        <div class="degrees"><button data-action="temp" data-d="-1" aria-label="${T().colder}">−</button><b>${degrees(g.temp[w], this.unit)}</b><button data-action="temp" data-d="1" aria-label="${T().warmer}">+</button></div>
        <label>${T().from} ${w ? `<input type="time" step="${this.interval * 60}" data-border="${w - 1}" value="${g.time[w - 1]}">` : '<b>00:00</b>'}</label>
        <label>${T().to} ${w < last ? `<input type="time" step="${this.interval * 60}" data-border="${w}" value="${g.time[w]}">` : '<b>24:00</b>'}</label>
        <button class="small" data-action="split"${g.time.length >= this.points || this.durationOf(g, w) < 4 * this.interval ? ' disabled' : ''}>${T().split}</button>
        <button class="small" data-action="remove"${last ? '' : ' disabled'}>${T().remove}</button></div>`;
    return `<div class="days">${DAYS.map((t, n) => `<button data-action="day" data-day="${t}" class="${g.days.includes(t) ? 'on' : ''}" aria-pressed="${g.days.includes(t)}">${T().days[n]}</button>`).join('')}</div>
      <div class="scale"><div class="bar">${sections}</div>${handles}</div>
      <div class="hours"><span>0</span><span>6</span><span>12</span><span>18</span><span>${T().end}</span></div>${fields}`;
  }

  durationOf(g, i) {
    return toMinutes(g.time[i]) - (i ? toMinutes(g.time[i - 1]) : 0);
  }

  /* Move border i, keep at least one interval distance to its neighbours */
  setBorder(g, i, m) {
    const min = (i ? toMinutes(g.time[i - 1]) : 0) + this.interval, max = toMinutes(g.time[i + 1]) - this.interval;
    g.time[i] = toTime(Math.min(max, Math.max(min, m)));
  }

  onDrag(e) {
    const handle = e.target.closest('.handle');
    if (!handle) return;
    e.preventDefault();
    const scale = handle.parentElement, gi = Number(handle.closest('.group').dataset.g), i = Number(handle.dataset.i);
    const g = this.groups[gi], rect = scale.getBoundingClientRect(), bar = scale.querySelectorAll('.bar button');
    const start = e.clientX, initial = toMinutes(g.time[i]);
    handle.setPointerCapture(e.pointerId);
    const move = ev => {
      const m = initial + (ev.clientX - start) / rect.width * 1440;
      this.setBorder(g, i, Math.abs(ev.clientX - start) < 3 ? initial : Math.round(m / DRAG_STEP) * DRAG_STEP);
      handle.style.left = toMinutes(g.time[i]) / 14.4 + '%';
      handle.querySelector('b').textContent = g.time[i];
      bar[i].style.flexGrow = this.durationOf(g, i);
      bar[i + 1].style.flexGrow = this.durationOf(g, i + 1);
    };
    const finish = () => {
      handle.removeEventListener('pointermove', move);
      const previous = this.selection;
      if (previous.g !== gi || (previous.i !== i && previous.i !== i + 1)) this.select(gi, i + 1);
      this.showGroup(gi);
      if (previous.g !== gi) this.showGroup(previous.g);
      this.setStatus('');
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', finish, { once: true });
  }

  onChange(e) {
    if (e.target.dataset.border === undefined) return;
    const g = this.selection.g;
    if (e.target.value) this.setBorder(this.groups[g], Number(e.target.dataset.border), Math.round(toMinutes(e.target.value) / this.interval) * this.interval);
    this.showGroup(g);
    this.setStatus('');
  }

  onClick(e) {
    if (e.target === this.dialog) {   // tapped beside the dialog: close only if nothing is being edited
      if (!this.groups) this.dialog.close();
      return;
    }
    const button = e.target.closest('[data-action]');
    if (!button) return;
    const box = button.closest('.group'), gi = box && Number(box.dataset.g), g = box && this.groups[gi];
    switch (button.dataset.action) {
      case 'close': this.dialog.close(); return;
      case 'profile':
        this.profile = this.choices[Number(button.dataset.i)];
        this.load();
        return;
      case 'edit': this.edit(); break;
      case 'cancel': this.showPlan(); break;
      case 'save': this.save(); return;
      case 'day':   // move the day from its previous group to this one
        this.groups.forEach(x => { x.days = x.days.filter(t => t !== button.dataset.day); });
        g.days.push(button.dataset.day);
        this.showEditor();
        break;
      case 'section': {
        const previous = this.selection.g;
        this.select(gi, Number(button.dataset.i));
        this.showGroup(gi);
        if (previous !== gi) this.showGroup(previous);
        break;
      }
      case 'temp': {
        const i = this.selection.i;
        g.temp[i] = Math.min(this.max, Math.max(this.min, Number(g.temp[i]) + Number(button.dataset.d) * this.step)).toFixed(1);
        this.showGroup(gi);
        break;
      }
      case 'split': {
        const i = this.selection.i, start = i ? toMinutes(g.time[i - 1]) : 0, end = toMinutes(g.time[i]), grid = end - start >= 120 ? 30 : this.interval;
        g.time.splice(i, 0, toTime(Math.round((start + end) / 2 / grid) * grid));
        g.temp.splice(i, 0, g.temp[i]);
        this.select(gi, i + 1);
        this.showGroup(gi);
        break;
      }
      case 'remove': {   // the neighbour takes over the time
        const i = this.selection.i;
        g.time.splice(i, 1);
        g.temp.splice(i, 1);
        g.time[g.time.length - 1] = '24:00';
        this.select(gi, Math.max(0, i - 1));
        this.showGroup(gi);
        break;
      }
      case 'group':
        this.groups.push({ ...copyOf(this.groups[this.selection.g]), days: [] });
        this.select(this.groups.length - 1, this.selection.i);
        this.showEditor();
        break;
    }
    this.setStatus('');
  }

  validate() {
    for (const g of this.groups.filter(x => x.days.length)) {
      let previous = 0;
      for (const t of g.time) {
        if (!/^\d\d:\d\d$/.test(t)) return T().noTime;
        if (toMinutes(t) % this.interval) return T().wrongStep(t, this.interval);
        if (toMinutes(t) <= previous) return T().order(t);
        previous = toMinutes(t);
      }
    }
    return '';
  }

  async save() {
    const error = this.validate();
    if (error) { this.setStatus(error, true); return; }
    const changed = {};
    this.groups.forEach(g => g.days.forEach(t => { changed[t] = copyOf(g); }));
    if (DAYS.every(t => isEqual(changed[t], this.plan[t]))) {
      this.showPlan();
      this.setStatus(T().unchanged);
      return;
    }
    const button = this.content.querySelector('[data-action=save]');
    button.disabled = true;
    this.setStatus(T().saving);
    try {
      const response = await (await fhemService.sendCommand(`set ${this.device} profile_data ${this.profile} ${JSON.stringify(changed)}`)).text();
      if (response.trim()) throw new Error(response.trim());
      const actual = await this.read(this.profile);   // read back to verify that FHEM really has the schedule
      if (!DAYS.every(t => isEqual(changed[t], actual[t]))) throw new Error(T().notTaken);
      this.plan = actual;
      this.showPlan();
      await this.send();
    } catch (e) {
      button.disabled = false;
      this.setStatus(T().notSaved + e.message, true);
    }
  }

  /* The schedule is already saved here, an error only concerns sending */
  async send() {
    const targets = splitList(this.target).join(',');
    if (targets) {
      try {
        const response = (await (await fhemService.sendCommand(`set ${this.device} send_to_device ${this.profile} ${targets}`)).text()).trim();
        if (response) throw new Error(response);
      } catch (e) {
        this.setStatus(T().notSent + e.message, true);
        return;
      }
    }
    this.setStatus(this.message || (targets ? T().sent(targets) : T().saved));
  }
}

window.customElements.define('ftui-weekprofile', FtuiWeekprofile);
