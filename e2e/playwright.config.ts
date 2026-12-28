/**
 * Tests de parcours (lot 0) : interface 0.13 en mode démonstration navigateur
 * (base en mémoire, aucun service réseau). Données fictives uniquement
 * (tests/fixtures/reference-dataset.ts). Aucun email réel ne peut partir :
 * l'envoi passe, quand un test en a besoin, par des services SIMULÉS
 * (tests/fakeServices.ts) qui n'ouvrent aucune connexion.
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: '../playwright-report' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:1420',
    trace: 'off',
    viewport: { width: 1440, height: 900 },
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 1420 --strictPort',
    cwd: '..',
    url: 'http://127.0.0.1:1420',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
