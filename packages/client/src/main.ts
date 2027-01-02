/**
 * Cycle Racing v2.0 entrypoint — mounts the SolidJS + Tailwind v4 UI shell
 * alongside the strictly decoupled imperative Three.js + Rapier + Colyseus engine.
 */
import './styles/app.css';
import { render } from 'solid-js/web';
import { App } from './ui/App';
import { V2GameEngine, initInitialLocale } from './engine/V2GameEngine';
import { applyDocumentLocale } from './i18n';

initInitialLocale();
applyDocumentLocale();

const sceneRoot = document.getElementById('scene-root')!;
const uiRoot = document.getElementById('ui-root')!;

const engine = new V2GameEngine(sceneRoot);
render(() => App({ actions: engine.getActions() }), uiRoot);
void engine.init();

(window as unknown as { __CYCLE_RACING_V2__?: V2GameEngine }).__CYCLE_RACING_V2__ = engine;

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
