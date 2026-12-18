// ═══════════════════════════════════════════════════════════════════════════
// Farm setup › AI — one place for the AI of a FarmBox (B3, 18 Dec 2026, owner: "approve all").
//
// Four sections, each the same piece of code that used to sit in its own corner, unchanged:
//   Assistant settings  assistant-settings.js (cards, learning, daily cap) + "Read every answer aloud" (this device)
//   AI permissions      team-ai-permissions.js   (was under the Team page)
//   AI access           team-ai.js aiLine        (was under the Team page; only who manages the team sees it, as there)
//   AI cost             aicost.js                (was under the Anthropic key in Settings › Integrations)
// What each control saves, and who may change it, is decided by the same calls and the database as before.
// ═══════════════════════════════════════════════════════════════════════════
import { rpc } from './api.js';
import { el } from './ui.js';
import { cardSettings } from './assistant-settings.js';
import { readAllOn, setReadAll } from './assistant-local.js';
import { aiPermissionsCard } from './team-ai-permissions.js';
import { aiLine } from './team-ai.js';
import { aiSpendLine, aiModelLine } from './aicost.js';
import { row, switchBox } from './settings.js';

function section(title, hint, ...body) {
  const s = el('section', 'set-sec');
  s.append(el('h3', 'set-title', title));
  if (hint) s.append(el('p', 'hint', hint));
  body.forEach(b => s.append(b));
  return s;
}

// AI access needs the team's AI data; as on the Team page it is drawn only when the person may edit it
function accessBody(farm, mount) {
  const paint = async () => {
    let ai = null;
    try { ai = await rpc('mcp_team', { p_farm: farm.id }, { quiet: true }); } catch { ai = null; }
    mount.textContent = '';
    if (ai?.may_edit) mount.append(aiLine({ ...ai, farm_id: farm.id }, paint));
    else mount.append(el('div', 'hint', 'Only the people who manage the team of this unit see and change who connects their own AI.'));
  };
  paint();
}

export function renderAiPlace(container, farm, ctx = {}) {
  container.textContent = '';
  const page = el('div', 'settings-page ai-place');

  const assist = el('div', 'set-list');
  assist.append(row('Read every answer aloud', 'On this device, typed questions and To check too. An answer to a spoken question is always read; any answer has its own speaker button. The first reading downloads the voice, about 450 MB.',
    switchBox(readAllOn(), on => setReadAll(on), 'Read every answer aloud')), cardSettings(farm?.id));

  const access = el('div', 'ai-place-access');
  accessBody(farm, access);

  const cost = el('div', 'set-list');
  cost.append(aiModelLine(), aiSpendLine(farm?.id));

  page.append(
    section('Assistant settings', null, assist),
    section('AI permissions', null, aiPermissionsCard(farm)),
    section('AI access', null, access),
    section('AI cost', 'The Anthropic key itself is on Farm setup › Settings › Integrations.', cost),
  );
  container.append(page);
}
