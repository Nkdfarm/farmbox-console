// ═══════════════════════════════════════════════════════════════════════════
// A person's profile window and its actions (spec §7.x) — opened from Tasks › Team
//
// One form for what used to be three trips through the Supabase dashboard: the
// account they sign in with, the access it carries, the job and the week. What
// they are responsible for, and in which order, is the Team page (team.js).
// ═══════════════════════════════════════════════════════════════════════════
import { rpc, fn } from './api.js';
import { el, field, input, selectBox, toast, drawer, confirmDrawer, suggestPassword, busy, faceIcon } from './ui.js';
import { personAiSection } from './team-ai.js';

// The words on screen are the job, not the database value.
export const ROLES = [
  ['farm_admin', 'Admin', 'Runs this unit: settings, people, plans, procedures.'],
  ['farm_manager', 'Farm manager', 'Runs the week: builds and validates the labour plan.'],
  ['farm_assistant', 'Farm assistant', 'Runs tasks and can plan a day. Cannot sign off the week.'],
  ['agronomist', 'Agronomist', 'Owns the crops: plans and validates the crop plan, edits this farm’s own crops, runs IPM. Cannot sign off the week.'],
  ['worker', 'Worker', 'Does the work: My Week, checklists, evidence.'],
  // the database's `trainee` (0020): called Student since 0.7.243, when four students joined FarmLab (owner 12 Oct 2026).
  // The job has no bundle of task families (Team › jobs), so nothing is given to a student unless somebody adds it.
  ['trainee', 'Student', 'Learns on the job: no work of their own unless you give some. Mainly extra scouting.'],
  ['technician', 'Technician', 'Maintenance and repairs.'],
  ['office', 'Office', 'Purchasing, records, reporting.'],
  // 0242 (owner 18 Oct 2026): somebody — staff or an outside freelancer — who is in the team only for their own AI
  ['ai_only', 'AI only', 'In the team only for their own Claude or ChatGPT, which reads what Farm setup › AI allows. Never on the task pages, no hours, no login here: their AI signs in with the e-mail below.'],
];
export const KIOSK_ROLE = ['kiosk', 'Entrance screen (kiosk computer)',
  'The touch screen at the entrance: shows the farm to everybody and changes nothing by itself; a person types their PIN on it to enter data as themselves. Not a person of the team: no name, no week. Listed under Entrance screens below the team.'];
export const roleLabel = v => v === 'kiosk' ? KIOSK_ROLE[1] : ROLES.find(r => r[0] === v)?.[1] ?? v;

// How somebody is employed, beside what they do (migration 0091). "On demand" is
// stored as casual: out of the week's capacity, called in only when needed.
export const EMPLOYMENT = [
  ['permanent', 'Permanent', 'In the week’s capacity. The planner gives them work freely.'],
  ['part_time', 'Part time', 'Planned like permanent, on the working days and hours set below.'],
  ['casual', 'On demand', 'Not in the week’s capacity. Called in only when nobody permanent can take the work, and the plan says so.'],
];
export const employmentLabel = v => EMPLOYMENT.find(r => r[0] === v)?.[1] ?? 'Permanent';

const WORKER_SLOTS = Array.from({ length: 10 }, (_, i) => `Worker ${i + 1}`);
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']];

let farm = null;      // { id, name, code }
let people = [];      // the site's people, as people() answers them
let afterSave = async () => {};

// The Team page (Tasks › Team, 0.7.222) is where the people are listed; it opens these windows and hands over
// the farm, the people and what to do after a change. What somebody is responsible for is set there, not here.
let me = null;       // the worker row of whoever is signed in, when the page knows it
let ai = null;       // mcp_team for a manager (0242): the AI access section of the form; null hides it
const take = ctx => { farm = ctx.farm; people = ctx.people || []; afterSave = ctx.done || (async () => {}); me = ctx.me || null; ai = ctx.ai || null; };
export function editPerson(ctx, p) { take(ctx); openPerson(p); }
export function personActions(ctx, p) { take(ctx); openActions(p); }

// ── add / edit ─────────────────────────────────────────────────────────────
function openPerson(p) {
  const isNew = !p;
  const d = drawer(isNew ? 'Add a person' : p.name,
                   isNew ? farm.name : roleLabel(p.role) + ' at ' + farm.name);

  const name = input({ id: 'p-name', value: p?.name ?? '', placeholder: 'First name, or Worker 1' });
  const surname = input({ id: 'p-surname', value: p?.surname ?? '', placeholder: 'Surname',
                          autocomplete: 'off' });
  const linkedin = input({ id: 'p-linkedin', type: 'url', value: p?.linkedin_url ?? '',
                           placeholder: 'https://www.linkedin.com/in/…', autocomplete: 'off' });
  const photo = photoPicker(p, name, linkedin);
  // the entrance screen (0301–0303; owner 14 Dec 2026: "a special role in team for kiosk mode computer"): offered when
  // adding only — a login of its own that shows the farm, nobody of the team (no name, no week), made by admin-user "kiosk"
  const roleList = ROLES.map(r => [r[0], r[1]]);
  if (isNew) roleList.push([KIOSK_ROLE[0], KIOSK_ROLE[1]]);
  const role = selectBox(roleList, p?.role ?? 'worker');
  role.id = 'p-role';
  const roleHint = el('div', 'hint');
  const setRoleHint = () => {
    roleHint.textContent = [...ROLES, KIOSK_ROLE].find(r => r[0] === role.value)?.[2] ?? '';
    slots.hidden = role.value !== 'worker';
    const screen = role.value === 'kiosk';
    personBits.forEach(n => { if (n) n.hidden = screen; });
    if (aiPart?.node) aiPart.node.hidden = screen;
    if (respPart) respPart.hidden = screen || role.value === 'ai_only';
    if (weekPart) weekPart.hidden = screen || role.value === 'ai_only';
    if (signPart) signPart.hidden = role.value === 'ai_only';
    if (screen) slots.hidden = true;
    acctHint.textContent = screen
      ? 'The entrance screen signs in to Naked Heart with this e-mail and password, typed once on it. Any address nobody else uses; nothing is sent to it.'
      : acctHintText;
    // AI only (0242): no week, no login, no responsibilities — the database forces the same whatever is sent
    save.textContent = screen ? 'Add entrance screen' : isNew ? 'Add person' : 'Save';
  };
  let weekPart = null, signPart = null, respPart = null, personBits = [], acctHint = null, acctHintText = '', aiPart = null, save = null;

  // Worker 1…10 — the slot names the weekly roster uses. Taken ones are shown
  // but cannot be picked twice.
  const slots = el('div', 'row');
  slots.style.marginTop = '2px';
  const taken = new Set(people.filter(x => x.worker_id !== p?.worker_id).map(x => x.name));
  WORKER_SLOTS.forEach(s => {
    const b = el('button', 'toggle', s);
    b.type = 'button';
    if (taken.has(s)) { b.disabled = true; b.title = 'already at this unit'; b.style.opacity = .4; }
    b.onclick = () => { name.value = s; name.dispatchEvent(new Event('input')); paintSlots(); };
    slots.append(b);
  });
  const paintSlots = () => [...slots.children].forEach(b =>
    b.setAttribute('aria-pressed', String(b.textContent === name.value)));
  name.addEventListener('input', paintSlots);
  role.onchange = setRoleHint;

  const email = input({ id: 'p-email', type: 'email', value: p?.email ?? '',
                        placeholder: 'name@farm.example', autocomplete: 'off' });
  const phone = input({ id: 'p-phone', value: p?.phone ?? '', placeholder: '+27 …' });

  // days and hours
  const dayRow = el('div', 'row');
  const chosen = new Set(p?.working_days ?? [1, 2, 3, 4, 5]);
  DAYS.forEach(([n, label]) => {
    const b = el('button', 'toggle', label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(chosen.has(n)));
    b.onclick = () => {
      chosen.has(n) ? chosen.delete(n) : chosen.add(n);
      b.setAttribute('aria-pressed', String(chosen.has(n)));
    };
    dayRow.append(b);
  });
  const hours = input({ id: 'p-hours', type: 'number', min: '1', max: '12', step: '0.5',
                        value: String(p?.hours_per_day ?? 8) });
  const employment = selectBox(EMPLOYMENT.map(r => [r[0], r[1]]), p?.employment ?? 'permanent');
  employment.id = 'p-employment';
  const empHint = el('div', 'hint');
  const setEmpHint = () => { empHint.textContent = EMPLOYMENT.find(r => r[0] === employment.value)?.[2] ?? ''; };
  employment.onchange = setEmpHint;
  setEmpHint();

  // the account
  const acct = el('div', 'field');
  acct.append(el('label', null, 'Password'));
  const pw = input({ id: 'p-pw', type: 'text', autocomplete: 'new-password',
                     placeholder: isNew ? 'at least 10 characters' : 'leave empty to keep the current one' });
  const pwRow = el('div', 'row');
  pwRow.style.alignItems = 'stretch';
  pw.style.flex = '1';
  const gen = el('button', 'btn btn-sm', 'Suggest');
  gen.type = 'button';
  gen.onclick = () => { pw.value = suggestPassword(); pw.focus(); pw.select(); };
  pwRow.append(pw, gen);
  acct.append(pwRow);
  acctHintText = isNew
    ? 'They sign in to Naked Brain with this e-mail and password. Write it down before you save — it is not shown again.'
    : p.has_login
      ? 'Type a new password only if you are resetting it. Changing the e-mail above changes the address they sign in with.'
      : 'Fill in an e-mail and a password to give this person a login.';
  acctHint = el('div', 'hint', acctHintText);
  acct.append(acctHint);

  // AI access (0242, here since 0.7.265): the tick, until when, what their own AI may read, the address to send
  aiPart = ai ? personAiSection(ai, p, role, email) : null;
  weekPart = el('div');
  weekPart.append(
    el('div', 'sec-title', 'Their week'),
    (() => { const f = field('Employment', employment); f.append(empHint); return f; })(),
    (() => { const f = el('div', 'field');
             f.append(el('label', null, 'Working days'), dayRow); return f; })(),
    field('Hours per day', hours));
  signPart = el('div');
  signPart.append(el('div', 'sec-title', 'Sign-in'), acct);
  respPart = el('div');
  respPart.append(
    el('div', 'sec-title', 'Responsible for'),
    el('div', 'hint', isNew
      ? 'What their job covers is theirs as soon as they are saved (Team › Jobs…). Add or take off a label, and set their numbers, on the Team page.'
      : 'Set on the Team page: click a label to change its number, ＋ to add one. A change of job brings the new job’s labels.'));
  const head = el('div', 'sec-title', 'The person');
  const nameF = field('Name', name), surnameF = field('Surname', surname), linkedinF = field('LinkedIn profile link', linkedin);
  const phoneF = field('Phone', phone);
  personBits = [head, nameF, surnameF, linkedinF, photo.node, phoneF];
  d.body.append(
    head, nameF, surnameF, linkedinF,
    photo.node,
    slots,
    (() => { const f = field('Job', role); f.append(roleHint); return f; })(),
    (() => {
      const g = el('div', 'grid2');
      g.append(field('E-mail', email), phoneF);
      return g;
    })(),
    aiPart?.node,
    weekPart, signPart, respPart,
  );
  paintSlots();
  d.box.addEventListener('paste', photo.onPaste);

  const cancel = el('button', 'btn', 'Cancel');
  cancel.onclick = d.close;
  save = el('button', 'btn btn-primary', isNew ? 'Add person' : 'Save');
  setRoleHint();
  let createdId = null;   // the login made by admin-user, kept when save_person fails after it: a second Save only saves the person
  save.onclick = async () => {
    if (role.value === 'kiosk') {
      const e = email.value.trim().toLowerCase(), pass = pw.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { toast('The entrance screen needs an e-mail to sign in with', 'bad'); email.focus(); return; }
      if (pass.length < 10) { toast('The password needs at least 10 characters', 'bad'); pw.focus(); return; }
      busy(save, true, 'Adding…');
      try {
        const r = await fn('admin-user', { action: 'kiosk', farm_id: farm.id, email: e, password: pass });
        d.close();
        toast(r?.reopened ? `${e} is an entrance screen again` : `Entrance screen added: sign in on it with ${e}, then Settings › Entrance screen (kiosk)`, 'ok');
        await afterSave();
      } catch (err) { busy(save, false, 'Add entrance screen'); toast(err.message, 'bad'); }
      return;
    }
    const body = {
      farm_id: farm.id,
      worker_id: p?.worker_id ?? null,
      name: name.value.trim(),
      surname: surname.value.trim(),
      linkedin_url: linkedinUrl(linkedin.value),
      photo_url: photo.value(),
      role: role.value,
      email: email.value.trim() || null,
      phone: phone.value.trim() || null,
      working_days: [...chosen].sort((a, b) => a - b),
      hours_per_day: Number(hours.value) || 8,
      employment: employment.value,
      // as they are: without it the database reads "active" and somebody switched off came back on at any edit (review 13 Oct 2026)
      active: p?.active ?? true,
    };
    if (!body.name) { toast('A name is needed', 'bad'); name.focus(); return; }
    const aiOnly = body.role === 'ai_only';
    if (!aiOnly && !body.working_days.length) { toast('Pick at least one working day', 'bad'); return; }
    if (aiOnly && !body.email && !p?.has_login) { toast('An AI-only person needs an e-mail: their AI signs in with it', 'bad'); email.focus(); return; }
    if (aiOnly && p?.has_login) {
      toast(`${body.name} signs in to Naked Heart: remove the login first (⋯ › Remove the login), then make them AI only`, 'bad'); role.focus(); return;
    }
    if (linkedin.value.trim() && !body.linkedin_url) {
      toast('That is not a LinkedIn link', 'bad'); linkedin.focus(); return;
    }
    const aiSays = aiPart?.check();
    if (aiSays) { toast(aiSays, 'bad'); return; }

    const wantsAccount = !aiOnly && !!pw.value.trim();
    if (wantsAccount && !body.email) { toast('A password needs an e-mail', 'bad'); email.focus(); return; }
    if (wantsAccount && pw.value.trim().length < 10) {
      toast('The password needs at least 10 characters', 'bad'); pw.focus(); return;
    }

    // The address somebody signs in with belongs to their account: it is changed there (admin-user "email",
    // 13 Oct 2026), asked first. The account stays the same one, so the password and the name beside what they did
    // stay — "remove the login and give a new one" would delete the account that name is read through (0231). This
    // form used to say "Saved" and leave them signing in with the old address.
    const newLogin = !isNew && p.has_login && (body.email || '').toLowerCase() !== (p.email || '').toLowerCase();
    if (newLogin && !body.email) {
      email.value = p.email || '';
      toast('Somebody with a login needs an e-mail: it is the address they sign in with', 'bad'); email.focus(); return;
    }
    if (newLogin) {
      body.email = body.email.toLowerCase();
      save.disabled = true;   // a double click must not open a second confirmation (heart-test 17 Dec 2026)
      const ok = await confirmDrawer('Change the sign-in e-mail?',
        `${body.name} will sign in with ${body.email} from now on${p.email ? `, no longer with ${p.email}` : ''}. ` +
        'The password stays the same, and so does everything recorded under their name.', 'Change the e-mail');
      save.disabled = false;
      if (!ok) return;
    }

    busy(save, true, isNew ? 'Adding…' : 'Saving…');
    const done = [];   // what was already changed on the login when a later step fails: said, so nobody thinks nothing happened
    let id = p?.worker_id ?? null;
    try {
      if (createdId || (wantsAccount && (isNew || !p.has_login))) {
        // account + access + person, in the edge function that holds the key
        if (!createdId) {
          const made = await fn('admin-user', { action: 'create', ...body, password: pw.value.trim() });
          createdId = made.worker_id;
        }
        done.push('the new login');
        const made = { worker_id: createdId };
        // admin-user writes the account and the roster row; the profile
        // (surname, LinkedIn, picture) goes through save_person like any edit.
        // a login given to somebody switched off brings them back, as admin-user just did: the profile must not undo it
        await rpc('save_person', { p: { ...body, active: true, worker_id: made.worker_id } });
        id = made.worker_id;
      } else {
        // the account first: refused there (an address another account has, a login used outside this FarmBox),
        // nothing is saved here either. The password too goes before the profile (it came after: a password refused —
        // a login used outside this FarmBox — was said in red over a profile already saved, in a window left open)
        if (newLogin) {
          await fn('admin-user', { action: 'email', farm_id: farm.id, worker_id: p.worker_id, email: body.email });
          done.push('the sign-in e-mail');
        }
        if (wantsAccount) {
          await fn('admin-user', { action: 'password', farm_id: farm.id,
                                   worker_id: p.worker_id, password: pw.value.trim() });
          done.push('the password');
        }
        const saved = await rpc('save_person', { p: body });   // the person's id (a new one for a new person)
        if (typeof saved === 'string') id = saved;
      }
      // the person is saved; AI access after it (it needs the job and the e-mail just saved)
      let aiFailed = null;
      try { await aiPart?.save(id); } catch (e) { aiFailed = e.message; }
      d.close();
      if (aiFailed) toast(`${body.name} saved, but not the AI access: ${aiFailed}`, 'bad');
      else toast(isNew ? `${body.name} added` : newLogin ? `Saved · ${body.name} signs in with ${body.email} now` : 'Saved', 'ok');
      await afterSave();
    } catch (e) {
      busy(save, false, isNew ? 'Add person' : 'Save');
      toast(done.length ? `${e.message} — ${done.join(' and ')} ${done.length > 1 ? 'were' : 'was'} changed, the rest was not saved: press Save again` : e.message, 'bad');
    }
  };
  d.footer.append(cancel, save);
}

// ── the picture ────────────────────────────────────────────────────────────
// Stored as a small square JPEG in the row itself (migration 0047), not as a
// link. LinkedIn lets no other site or server fetch a profile (it answers 999
// to cloud servers), so "from LinkedIn" is: open the profile, right-click the
// photo › Copy image, and paste it here (Ctrl+V, or the button). The owner
// found a one-click bookmark too complex (18 Sept 2026).
const PHOTO_PX = 160;

function linkedinUrl(v) {
  v = v.trim();
  if (!v) return '';
  if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
  try {
    const u = new URL(v);
    return /(^|\.)linkedin\.com$/i.test(u.hostname) ? u.href : '';
  } catch { return ''; }
}

function photoPicker(p, nameInput, linkedinInput) {
  let value = p?.photo_url ?? '';
  let waiting = false;
  const node = el('div', 'field');
  node.append(el('label', null, 'Picture'));

  const row = el('div', 'row photo-row');
  const preview = el('div', 'avatar lg photo-preview');
  const file = input({ type: 'file', accept: 'image/*' });
  file.hidden = true;
  const add = el('button', 'btn btn-sm', 'Add picture');
  add.type = 'button';
  const fromLi = el('button', 'btn btn-sm', 'Take picture from LinkedIn');
  fromLi.type = 'button';
  const remove = el('button', 'btn btn-sm btn-ghost', 'Remove');
  remove.type = 'button';
  row.append(preview, add, fromLi, remove, file);
  const steps = el('ol', 'hint photo-steps');
  ['Click Take picture from LinkedIn and the profile opens.',
   'Right-click their photo and choose Copy image.',
   'Come back to the form and press Ctrl+V, or click Paste picture.']
    .forEach(t => steps.append(el('li', null, t)));
  const hint = el('div', 'hint');
  node.append(row, steps, hint);

  const paint = msg => {
    preview.textContent = '';
    if (value) {
      const img = new Image();
      img.alt = '';
      img.src = value;
      preview.append(img);
      preview.classList.add('has-photo');
    } else {
      preview.classList.remove('has-photo');
      preview.append(faceIcon());
    }
    remove.hidden = !value;
    hint.textContent = msg ?? '';
  };
  const done = () => { waiting = false; fromLi.textContent = 'Take picture from LinkedIn'; };
  const take = async blob => {
    try { value = await shrink(blob); done(); paint(); }
    catch { paint('That file is not a picture this browser can read.'); }
  };

  add.onclick = () => file.click();
  file.onchange = () => { if (file.files[0]) take(file.files[0]); file.value = ''; };
  remove.onclick = () => { value = ''; paint(); };
  nameInput.addEventListener('input', () => { if (!value) preview.textContent =
    (nameInput.value.trim()[0] || '?').toUpperCase(); });

  // First press opens the profile; the second pastes the copied photo.
  fromLi.onclick = async () => {
    if (!waiting) {
      const url = linkedinUrl(linkedinInput.value);
      if (!url) { toast('Put their LinkedIn profile link in first', 'bad'); linkedinInput.focus(); return; }
      window.open(url, '_blank', 'noopener');
      waiting = true;
      fromLi.textContent = 'Paste picture';
      paint();
      return;
    }
    try {
      for (const it of await navigator.clipboard.read()) {
        const type = it.types.find(t => t.startsWith('image/'));
        if (type) { await take(await it.getType(type)); return; }
      }
      paint('No picture on the clipboard yet — on LinkedIn, right-click the photo › Copy image.');
    } catch {
      paint('The browser would not read the clipboard — press Ctrl+V instead.');
    }
  };

  // Ctrl+V anywhere in the form; a paste of text into a field is left alone.
  const onPaste = e => {
    const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    take(item.getAsFile());
  };

  paint();
  return { node, value: () => value, onPaste };
}

// Centre-crop to a square, scale to PHOTO_PX, JPEG.
async function shrink(blob) {
  const bmp = await createImageBitmap(blob);
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = c.height = PHOTO_PX;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, PHOTO_PX, PHOTO_PX);
  bmp.close?.();
  return c.toDataURL('image/jpeg', 0.85);
}

// ── the row menu ───────────────────────────────────────────────────────────
function openActions(p) {
  const d = drawer(p.name, roleLabel(p.role) + (p.active ? '' : ' · switched off'));
  const list = el('div', 'resp');
  // your own line: you could ban or delete your own account and be locked out with nobody told (review 13 Oct 2026)
  const self = !!me && p.worker_id === me;

  const item = (label, hint, cls, run) => {
    const b = el('button', 'btn ' + (cls || ''), label);
    b.style.justifyContent = 'flex-start';
    b.onclick = async ev => { busy(b, true); try { await run(ev); } finally { busy(b, false); } };   // E2: shows it is working, and cannot be pressed twice
    const w = el('div', 'field');
    w.append(b);
    if (hint) w.append(el('div', 'hint', hint));
    list.append(w);
  };

  if (p.has_login) {
    item('Reset the password', 'Give them a new one to sign in with.', '', async () => {
      d.close();
      await resetPassword(p);
    });
    if (!self) item('Remove the login', 'Keeps them on the roster and in the history; they can no longer sign in.',
         '', async () => {
      d.close();
      if (!await confirmDrawer('Remove the login?',
        `${p.name} will stay on the roster and keep every run they signed, but will no longer sign in here with ` +
        `${p.email || 'their e-mail'}. The account itself is deleted unless another unit still uses it.`, 'Remove the login', true)) return;
      await act({ action: 'unlink', worker_id: p.worker_id }, 'Login removed');
    });
  } else {
    item('Give them a login', 'Add an e-mail and a password on the Edit form.', '', () => {
      d.close(); openPerson(p);
    });
  }

  // The entrance screen's PIN (0301–0302): 4 digits made by the database, unique on the farm, shown once. A new one
  // replaces the old (and ends a session open with it). For somebody active with a login of their own.
  if (p.has_login && p.active) {
    item('Give a PIN for the entrance screen', 'Four digits, made for them and shown once; only managers give PINs. They type it on the entrance screen to enter data as themselves. A new PIN replaces the old one.', '', async () => {
      d.close();
      await givePin(p);
    });
    item('Remove the PIN', 'Their PIN no longer opens the entrance screen.', '', async () => {
      d.close();
      try {
        const had = await rpc('clear_person_pin', { p_worker: p.worker_id });
        toast(had ? `${p.name}'s PIN is removed` : `${p.name} had no PIN`, 'ok');
      } catch (e) { toast(e.message, 'bad'); }
    });
  }

  // your storm code (0316): four digits you choose, asked before the storm protection of the roof windows is changed
  if (p.active && self) {
    const at = el('div', 'field'); list.append(at);
    import('./stormcode.js').then(m => m.myCodeCard()).then(c => {
      if (!c) { at.remove(); return; }
      const b = el('button', 'btn', c.set ? 'Change your storm code' : 'Set your storm code');
      b.style.justifyContent = 'flex-start';
      b.onclick = async () => { d.close(); await c.press(b); };
      at.append(b, el('div', 'hint', 'Four digits you choose yourself. Asked before the storm protection of the roof windows is changed; 5 wrong tries lock it for 15 minutes.'));
    }).catch(() => at.remove());
  }

  if (p.active && self) {
    list.append(el('div', 'note', 'This is you: another admin switches you off or removes you.'));
  } else if (p.active) {
    item('Switch off', 'For somebody away for a while: they keep their history, drop out of the plan and cannot sign in. Bring back undoes it.', 'btn-danger',
      async () => {
        d.close();
        if (!await confirmDrawer('Switch off?',
          `${p.name} will not appear in the labour plan and cannot sign in. ` +
          `Everything they have done stays.`, 'Switch off', true)) return;
        await act({ action: 'disable', worker_id: p.worker_id }, `${p.name} is switched off`);
      });
  } else {
    item('Bring back', 'They return to the roster and can sign in again.', '', async () => {
      d.close();
      await act({ action: 'enable', worker_id: p.worker_id }, `${p.name} is active again`);
    });
  }

  if (p.open_tasks) {
    list.append(el('div', 'note',
      `${p.open_tasks} open task${p.open_tasks === 1 ? '' : 's'} are assigned to ${p.name}. ` +
      `Switching them off leaves those tasks for the next plan to reassign.`));
  }

  // Out of the team for good (0.7.246, FarmBox 0230; owner 12 Oct 2026: "add the possibility to remove a user from the
  // team"). What it does depends on what the person has on record, so that is asked first and said before anything
  // happens: somebody who never worked is erased; somebody who did is switched off, and what they did keeps their name.
  if (!self) item('Remove from the team', 'For somebody who has left, or was added by mistake.', 'btn-danger', async () => {
    d.close();
    let h;
    try { h = await rpc('person_history', { p_worker: p.worker_id }); }
    catch (e) { toast(e.message, 'bad'); return; }
    const n = Number(h?.total || 0);
    // (with work on record the login is shut, not deleted: the name beside what they made is read through it — 0.7.247)
    const ok = n
      ? await confirmDrawer(`Remove ${p.name} from the team?`,
          `${p.name} has work on record: ${historyWords(h.what)}. Erasing them would lose who did it, so they are switched off instead — ` +
          `out of the team and the plan, listed under "Switched off"${p.has_login ? ', and they can no longer sign in' : ''}. ` +
          `Everything they did stays under their name.`,
          p.active ? 'Switch off' : 'Keep switched off', true)
      : await confirmDrawer(`Remove ${p.name} for good?`,
          `Nothing ${p.name} did is on record, so they can be erased: their place in the team, what they are responsible for` +
          (p.open_tasks ? `, their name on ${p.open_tasks} open task${p.open_tasks === 1 ? '' : 's'}` : '') +
          `${p.has_login ? ' and their login' : ''}. This cannot be undone.`, 'Remove for good', true);
    if (!ok) return;
    try {
      const r = await fn('admin-user', { farm_id: farm.id, action: 'remove', worker_id: p.worker_id });
      toast(r?.removed ? `${p.name} is removed from the team` : `${p.name} is switched off; what they did stays on record`, 'ok');
      await afterSave();
    } catch (e) { toast(e.message, 'bad'); }
  });

  d.body.append(list);
  const close = el('button', 'btn', 'Close');
  close.onclick = d.close;
  d.footer.append(close);
}

// A new PIN, shown once in big digits (it is not kept anywhere readable: the database holds only its hash).
async function givePin(p) {
  let pin;
  try { pin = await rpc('new_person_pin', { p_worker: p.worker_id }); }
  catch (e) { toast(e.message, 'bad'); return; }
  const d = drawer(`${p.name}'s PIN`, 'For the entrance screen');
  const big = el('div', 'kpin-show', String(pin));
  d.body.append(big,
    el('p', null, `Give it to ${p.name} now: it is shown only this once. On the entrance screen they tap Enter data and type it; they then enter data as themselves, until they tap Done or leave the screen untouched for 2 minutes.`),
    el('p', 'hint', 'Forgotten or seen by somebody else? Give a new one: the old one stops working at once.'));
  const ok = el('button', 'btn btn-primary', 'Close');
  ok.onclick = d.close;
  d.footer.append(ok);
}

async function resetPassword(p) {
  const d = drawer('Reset the password', p.name);
  const pw = input({ type: 'text', value: suggestPassword(), autocomplete: 'new-password' });
  const row = el('div', 'row');
  pw.style.flex = '1';
  const gen = el('button', 'btn btn-sm', 'Suggest');
  gen.type = 'button';
  gen.onclick = () => { pw.value = suggestPassword(); };
  row.append(pw, gen);
  const f = el('div', 'field');
  f.append(el('label', null, 'New password'), row,
           el('div', 'hint', 'Write it down before you save — it is not shown again.'));
  d.body.append(f);

  const cancel = el('button', 'btn', 'Cancel');
  cancel.onclick = d.close;
  const ok = el('button', 'btn btn-primary', 'Set password');
  ok.onclick = async () => {
    if (pw.value.trim().length < 10) { toast('At least 10 characters', 'bad'); return; }
    busy(ok, true, 'Setting…');
    try {
      await fn('admin-user', { action: 'password', farm_id: farm.id,
                               worker_id: p.worker_id, password: pw.value.trim() });
      d.close();
      toast('Password set', 'ok');
    } catch (e) { busy(ok, false, 'Set password'); toast(e.message, 'bad'); }
  };
  d.footer.append(cancel, ok);
}

// what a person has on record, in a few words: "12 checklists, 3 notes, 40 photos"
const HISTORY = { checklist_run: ['checklist', 'checklists'], task_time: ['timed task', 'timed tasks'], time_entry: ['time entry', 'time entries'],
                  scout_note: ['note', 'notes'], task_feedback: ['feedback', 'feedbacks'], scout_observation: ['photo', 'photos'],
                  trap_reading: ['trap count', 'trap counts'], tasks: ['task worked on', 'tasks worked on'], task: ['task closed', 'tasks closed'],
                  task_item: ['task line', 'task lines'], issue: ['case', 'cases'], harvest: ['harvest', 'harvests'],
                  sump_reading: ['sump reading', 'sump readings'], greenhouse_opinion: ['AI report asked', 'AI reports asked'],
                  zone_opinion: ['AI opinion asked', 'AI opinions asked'], labour_plan: ['plan validated', 'plans validated'],
                  crop_plan: ['crop plan validated', 'crop plans validated'], purchase_order: ['order', 'orders'] };
function historyWords(what) {
  const rows = Object.entries(what || {}).sort((x, y) => y[1] - x[1]);
  const said = rows.slice(0, 4).map(([k, v]) => { const w = HISTORY[k]; return w ? `${v} ${Number(v) === 1 ? w[0] : w[1]}` : `${v} in ${k.replace(/_/g, ' ')}`; });
  return said.join(', ') + (rows.length > 4 ? ', and more' : '');
}

async function act(body, okMessage) {
  try {
    await fn('admin-user', { farm_id: farm.id, ...body });
    toast(okMessage, 'ok');
    await afterSave();
  } catch (e) { toast(e.message, 'bad'); }
}
