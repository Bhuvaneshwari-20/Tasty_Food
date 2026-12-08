import { APP_URL } from './config';
import { MENU } from './menu';

// Pass to <NavigationContainer linking={linking}>.
// Scanning the machine QR  <APP_URL>/m/<qr_token>  with the phone camera opens the app on that machine's details.
// (older links <APP_URL>/machine/<code or token> still open too)
// Every menu screen also gets its own web address (e.g. /indent-list), so a browser refresh / bookmark stays on that page.
// prefixes must never contain undefined: React Navigation reads every prefix with .match() and crashes otherwise.
const kebab = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
const screens = { Home: '', MachineQr: { path: 'm/:token', alias: ['machine/:token'] } };
MENU.forEach((m) => { if (m.screen && !screens[m.screen]) screens[m.screen] = kebab(m.screen); });

export const linking = {
  prefixes: [APP_URL].filter((p) => typeof p === 'string' && p.length > 0),
  config: { screens },
};
