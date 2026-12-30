import { SHARED_PACKAGE_NAME } from '@cycle-racing/shared';

const app = document.querySelector<HTMLDivElement>('#app');
if (app) {
  app.textContent = 'Cycle Racing booting…';
}

console.log(`[cycle-racing] client skeleton ready (shared: ${SHARED_PACKAGE_NAME})`);
