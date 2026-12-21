import { expect, test, type Page } from '@playwright/test';

const EMAIL = process.env.E2E_EMAIL ?? 'admin@example.com';
const PASSWORD = process.env.E2E_PASSWORD ?? '';
const shots = process.env.E2E_SCREENSHOTS;

async function login(page: Page) {
  await page.goto('/login');
  await page.evaluate(() => localStorage.removeItem('ivf.lang'));
  await page.goto('/login');
  await page.getByLabel(/adresse e-mail/i).fill(EMAIL);
  await page.getByLabel(/mot de passe/i).fill(PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('heading', { name: /^Bonjour/ })).toBeVisible(); // dashboard greeting
}

test.describe('coordinator workflows', () => {
  test.skip(!PASSWORD, 'Set E2E_PASSWORD (and E2E_EMAIL) to run the end-to-end tests');

  test('French is the default; Arabic switches to RTL; English works', async ({ page }) => {
    await login(page);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('link', { name: 'Tous les clients' })).toBeVisible();
    await page.getByRole('button', { name: 'عربي' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('link', { name: 'لوحة التحكم' })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/dashboard-ar.png`, fullPage: true });
    await page.getByRole('button', { name: 'EN' }).click();
    await expect(page.getByRole('link', { name: 'Dashboard' })).toBeVisible();
    await page.getByRole('button', { name: 'FR' }).click();
  });

  test('register a client, detect duplicates, add an appointment and a flight', async ({ page }) => {
    await login(page);
    const last = `E2E${Date.now()}`;
    await page.getByRole('button', { name: 'Inscrire un client' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Prénom').fill('Camille');
    await dlg.getByLabel(/^Nom \*/).fill(last);
    await dlg.getByLabel('E-mail', { exact: true }).fill(`${last.toLowerCase()}@example.test`);
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('heading', { name: `Camille ${last}` })).toBeVisible();
    await expect(page.getByText(/IVF-\d{4}-\d{4}/).first()).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/client-overview-fr.png`, fullPage: true });

    // Duplicate detection on a second registration with the same e-mail
    await page.goto('/clients');
    await page.getByRole('button', { name: 'Nouveau client' }).click();
    const dlg2 = page.getByRole('dialog');
    await dlg2.getByLabel('Prénom').fill('Autre');
    await dlg2.getByLabel(/^Nom \*/).fill('Personne');
    await dlg2.getByLabel('E-mail', { exact: true }).fill(`${last.toLowerCase()}@example.test`);
    await dlg2.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(dlg2.getByText('Doublon possible')).toBeVisible();
    await dlg2.getByRole('button', { name: 'Annuler' }).click();

    // Appointment from the client profile
    await page.getByPlaceholder(/Nom, référence/).fill(last);
    await page.getByRole('cell', { name: `Camille ${last}` }).click();
    await page.getByRole('tab', { name: /Rendez-vous/ }).click();
    await page.getByRole('button', { name: 'Nouveau rendez-vous' }).click();
    const ad = page.getByRole('dialog');
    await ad.getByLabel('Type de rendez-vous').fill('Consultation initiale');
    const d = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    await ad.getByLabel('Date et heure').fill(`${d}T10:30`);
    await ad.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('cell', { name: 'Consultation initiale' })).toBeVisible();
    await expect(page.getByText('Demandé').first()).toBeVisible();

    // Flight
    await page.getByRole('tab', { name: 'Vols et voyage' }).click();
    await page.getByRole('button', { name: 'Ajouter un vol' }).click();
    const fd = page.getByRole('dialog');
    await fd.getByLabel('Numéro de vol').fill('AF1838');
    await fd.getByLabel('Statut').selectOption('CONFIRMED');
    await fd.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('AF1838')).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/client-travel-fr.png`, fullPage: true });

    // Pending actions page lists the unconfirmed appointment
    await page.goto('/pending');
    await expect(page.getByText(`Camille ${last}`).first()).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/pending-fr.png`, fullPage: true });
  });

  test('calendar and reports pages render', async ({ page }) => {
    await login(page);
    await page.getByRole('link', { name: 'Rendez-vous', exact: true }).click();
    await page.getByRole('tab', { name: 'Mois' }).click();
    if (shots) await page.screenshot({ path: `${shots}/calendar-month-fr.png`, fullPage: true });
    await page.getByRole('link', { name: 'Rapports et exports' }).click();
    await expect(page.getByText('Export Excel')).toBeVisible();
    await expect(page.getByText('Import Excel')).toBeVisible();
  });

  test('feature pack screens: Turkish, driver sheet, quotes, settings', async ({ page }) => {
    await login(page);
    // Turkish interface (left-to-right)
    await page.getByRole('button', { name: 'TR', exact: true }).first().click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await page.getByRole('button', { name: 'FR', exact: true }).first().click();
    // Driver sheet
    await page.getByRole('link', { name: 'Vols et voyages' }).click();
    await page.getByRole('tab', { name: 'Feuille chauffeur' }).click();
    await expect(page.getByRole('button', { name: 'Copier pour WhatsApp' })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/driver-sheet-fr.png`, fullPage: true });
    // Settings: security, integrations, checklists
    await page.getByRole('link', { name: 'Paramètres' }).click();
    await expect(page.getByText('Double authentification (2FA)')).toBeVisible();
    await expect(page.getByText('Synchronisation du calendrier')).toBeVisible();
    await page.getByRole('tab', { name: 'Intégrations et rappels' }).click();
    await expect(page.locator('input[value$="/api/public/enquiries"]')).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/integrations-fr.png`, fullPage: true });
    await page.getByRole('tab', { name: 'Checklists par parcours' }).click();
    await expect(page.getByRole('button', { name: 'Ajouter une tâche' }).first()).toBeVisible();
  });
});
