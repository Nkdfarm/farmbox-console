// ═══════════════════════════════════════════════════════════════════════════
// FarmNet — the farm's FarmNet controller, live, on a page of its own
// (migration 0272, edge function `farmnet`; owner, 5 Nov 2026: "start building
// the page to manage the Farmnet information and control", then "a dedicated
// page dashboard in naked heart where control and read all main information of
// farmnet software"; who may send a command: "farm manager and admin").
//
// Everything is asked of FarmNet itself through the function, which signs each
// call (the controller's key never reaches the browser). Five tabs:
//   Irrigation  the water's way (tanks drawn to their level), today's programs on a clock, the recipes
//               drawn and, for the Admin and Farm manager, changed (20 Nov 2026); runs
//               A sun-cycle program opens its own simple panel (farmnet/suncycle.js, 21 Nov 2026)
//   Mixing      each mixer live; its programs, its runs, the recipes in a list
//   Climate     each zone's devices and their state; its setpoints
//   Sensors     every signal source FarmNet has, live values and history
//   Alarms      now, and the past ones
// Commands (the log of every command, 0272) went on 17 Dec 2026 (design review A8): Dashboard › History filtered on
// FarmNet (#/farmnet/commands opens it); Cameras went to Farm setup › Devices (A13).
// The Overview tab was removed on 17 Dec 2026 (#/farmnet/overview opens Irrigation); farmnet/overview.js keeps
// the helpers other pages share.
// The farm's Admin and Farm manager also get the commands: start an irrigation
// or a mixing program by hand, pause, resume, stop the current run, change a
// zone's setpoints. Each one is confirmed here, checked again in the function
// (no deleting, no device settings, no shutting the system down) and logged.
// Farm setup › FarmNet & sensors (Connections until 17 Dec 2026) keeps what comes in through `ingest`.
// ═══════════════════════════════════════════════════════════════════════════
export { renderFnMixing, renderFnClimate } from './farmnet/control.js';
export { renderFnIrrigation } from './farmnet/irrigation.js';
export { renderFnSensors, renderFnAlarms } from './farmnet/sensors.js';
export { forgetFarmnet } from './farmnet/shell.js';   // the answers kept for opening a page at once (shell.js): gone at sign-out
