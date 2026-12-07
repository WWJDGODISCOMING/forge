// Refresh Forge: pick a real plugged-in iPhone, including a brand-new one
// whose details Xcode has not finished filling in. Synthetic device lists only.
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { test, eq, assert } from './harness.js';

const script = readFileSync(new URL('../scripts/Refresh Forge.command', import.meta.url), 'utf8');

function pickerSource() {
  const m = script.match(/UDID_NAME="\$\(node -e '\n([\s\S]*?)\n' "\$DEVICES"/);
  assert(m, 'Refresh Forge.command still has the node picker');
  return m[1];
}

function pick(devices) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-refresh-'));
  const file = join(dir, 'devices.json');
  writeFileSync(file, JSON.stringify({ result: { devices } }));
  try {
    return execFileSync(process.execPath, ['-e', pickerSource(), file], { encoding: 'utf8' }).trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function device(overrides) {
  const { name, udid, identifier, deviceType, reality, marketingName, pairingState, tunnelState, transportType, ddiServicesAvailable, developerModeStatus, ...rest } = overrides;
  const hardwareProperties = { deviceType: deviceType ?? 'iPhone' };
  if (reality !== undefined) hardwareProperties.reality = reality;
  if (marketingName !== undefined) hardwareProperties.marketingName = marketingName;
  if (udid !== undefined) hardwareProperties.udid = udid;
  const connectionProperties = { pairingState: pairingState ?? 'paired' };
  if (tunnelState !== undefined) connectionProperties.tunnelState = tunnelState;
  if (transportType !== undefined) connectionProperties.transportType = transportType;
  const deviceProperties = { name: name ?? 'iPhone' };
  if (ddiServicesAvailable !== undefined) deviceProperties.ddiServicesAvailable = ddiServicesAvailable;
  if (developerModeStatus !== undefined) deviceProperties.developerModeStatus = developerModeStatus;
  const out = { hardwareProperties, connectionProperties, deviceProperties };
  if (identifier !== undefined) out.identifier = identifier;
  return Object.assign(out, rest);
}

const newWired = device({
  name: 'New iPhone',
  udid: 'UDID-NEW',
  identifier: 'ID-NEW',
  pairingState: 'paired',
  tunnelState: 'disconnected',
  transportType: 'wired',
  ddiServicesAvailable: false,
});
const oldUnavailable = device({
  name: 'Old iPhone',
  udid: 'UDID-OLD',
  marketingName: 'iPhone 17 Pro Max',
  reality: 'physical',
  pairingState: 'paired',
  tunnelState: 'unavailable',
  ddiServicesAvailable: false,
  developerModeStatus: 'enabled',
});
const sim = device({
  name: 'iPhone Simulator',
  udid: 'UDID-SIM',
  marketingName: 'iPhone 17',
  reality: 'simulated',
  pairingState: 'paired',
  tunnelState: 'disconnected',
  transportType: 'sameMachine',
});

test('Refresh Forge picks a wired iPhone even when reality is still missing', () => {
  eq(pick([newWired, oldUnavailable, sim]), 'UDID-NEW\tNew iPhone');
});

test('Refresh Forge never picks a simulator', () => {
  eq(pick([sim]), '');
  eq(pick([sim, oldUnavailable]), '');
});

test('Refresh Forge prefers a connected tunnel, then a wired cable, then any paired phone that is not unavailable', () => {
  const connected = device({ name: 'Wi-Fi iPhone', udid: 'UDID-WIFI', reality: 'physical', tunnelState: 'connected', transportType: 'localNetwork' });
  const wired = device({ name: 'Cable iPhone', udid: 'UDID-CABLE', reality: 'physical', tunnelState: 'disconnected', transportType: 'wired' });
  const wifiDown = device({ name: 'Other iPhone', udid: 'UDID-OTHER', reality: 'physical', tunnelState: 'disconnected', transportType: 'localNetwork' });
  eq(pick([wifiDown, wired, connected]), 'UDID-WIFI\tWi-Fi iPhone');
  eq(pick([wifiDown, wired, oldUnavailable]), 'UDID-CABLE\tCable iPhone');
  eq(pick([oldUnavailable, wifiDown]), 'UDID-OTHER\tOther iPhone');
  eq(pick([oldUnavailable]), '');
});

test('Refresh Forge can use the CoreDevice identifier when udid is not filled in yet', () => {
  const bare = device({
    name: 'New iPhone',
    identifier: 'ID-BARE',
    pairingState: 'paired',
    tunnelState: 'disconnected',
    transportType: 'wired',
    ddiServicesAvailable: false,
  });
  delete bare.hardwareProperties.udid;
  eq(pick([bare]), 'ID-BARE\tNew iPhone');
});

test('Refresh Forge explains when Xcode is still preparing a new iPhone', () => {
  assert(script.includes('Failed to prepare the device for development'));
  assert(script.includes('developer disk image could not be mounted'));
  assert(script.includes('Xcode is still getting your new iPhone ready. Keep it plugged in and unlocked, wait a few minutes (Xcode → Window → Devices and Simulators shows progress), then try again.'));
  assert(!script.includes('reality === "physical"'), 'old physical-only filter is gone');
});
