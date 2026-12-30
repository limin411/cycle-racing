import { SHARED_PACKAGE_NAME } from '@cycle-racing/shared';

export const SERVER_PACKAGE_NAME = '@cycle-racing/server';

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(`[cycle-racing] server skeleton ready (shared: ${SHARED_PACKAGE_NAME})`);
}
