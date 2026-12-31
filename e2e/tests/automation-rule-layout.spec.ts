/**
 * Issue #131: on /automation the "New rule" form shows Name, Survey and When in one row with their labels on
 * top, the same height and equal gaps; the sections have space between them; the message box shows its
 * whole placeholder; on a phone the three fields stack. Set SHOTS=<folder> to also save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

const run = `ar${Date.now().toString(36)}`;
const shots = process.env.SHOTS;

const layout = (page: Page) =>
  page.getByTestId('rule-fields').evaluate((grid) => {
    const labels = [...grid.querySelectorAll(':scope > label')].slice(0, 3);
    return labels.map((l) => {
      const control = l.querySelector('input, select')!.getBoundingClientRect();
      const text = l.firstChild!; // the label text node
      const range = document.createRange();
      range.selectNodeContents(text);
      const t = range.getBoundingClientRect();
      return { textBottom: t.bottom, textLeft: t.left, top: control.top, left: control.left, right: control.right, height: control.height };
    });
  });

test('Automation: New rule form fields line up (issue #131)', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an organization' }).click();
  await page.getByLabel('Organization').fill(`E2E Rules ${run}`);
  await page.getByLabel('Your name').fill('E2E Admin');
  await page.getByLabel('Email').fill(`admin-${run}@test.zapx`);
  await page.getByLabel('Password').fill('e2e-password-123');
  await page.getByLabel('Type it again').fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('dashboard-surveys')).toBeVisible();

  await page.goto('/automation');
  await page.getByTestId('new-rule').click();
  const editor = page.getByTestId('rule-editor');
  await expect(editor).toBeVisible();

  // Desktop: one row, labels above their fields, same height, equal gaps.
  const [name, survey, when] = await layout(page);
  for (const f of [name!, survey!, when!]) {
    expect(f.textBottom).toBeLessThanOrEqual(f.top + 1); // label on top
    expect(Math.abs(f.textLeft - f.left)).toBeLessThan(4); // label starts where the field starts
  }
  expect(Math.abs(name!.top - survey!.top)).toBeLessThan(1);
  expect(Math.abs(name!.top - when!.top)).toBeLessThan(1);
  expect(Math.abs(name!.height - survey!.height)).toBeLessThan(1);
  expect(Math.abs(name!.height - when!.height)).toBeLessThan(1);
  expect(Math.abs(survey!.left - name!.right - (when!.left - survey!.right))).toBeLessThan(1);

  // Space between "Only if" and "Then".
  const addCondition = (await editor.getByRole('button', { name: 'Add condition' }).boundingBox())!;
  const then = (await editor.getByRole('heading', { name: 'Then' }).boundingBox())!;
  expect(then.y - (addCondition.y + addCondition.height)).toBeGreaterThanOrEqual(20);

  // The message box shows its whole placeholder.
  const message = editor.getByLabel('Action 1 message');
  const fits = await message.evaluate((el: HTMLInputElement) => {
    const s = getComputedStyle(el);
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const pad = parseFloat(s.paddingLeft) + parseFloat(s.paddingRight);
    return ctx.measureText(el.placeholder).width + pad <= el.clientWidth;
  });
  expect(fits).toBe(true);

  // The form still works: a schedule trigger shows its own row, and the rule saves.
  await editor.getByLabel('Name').fill('Layout check');
  await editor.getByLabel('Trigger').selectOption('schedule');
  await expect(page.getByTestId('rule-schedule')).toBeVisible();
  const scheduleTop = (await page.getByTestId('rule-schedule').boundingBox())!.y;
  expect(scheduleTop).toBeGreaterThan(name!.top + name!.height);
  if (shots) await editor.screenshot({ path: `${shots}/automation-rule-desktop.png` });
  await editor.getByLabel('Trigger').selectOption({ index: 0 });
  if (shots) await editor.screenshot({ path: `${shots}/automation-rule-desktop-event.png` });

  // Phone: the three fields stack, labels still on top, nothing sticks out sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  const [n2, s2, w2] = await layout(page);
  expect(s2!.top).toBeGreaterThan(n2!.top + n2!.height);
  expect(w2!.top).toBeGreaterThan(s2!.top + s2!.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  if (shots) await editor.screenshot({ path: `${shots}/automation-rule-phone.png` });

  await page.setViewportSize({ width: 1440, height: 900 });
  await editor.getByTestId('save-rule').click();
  await expect(page.getByTestId('rule-Layout check')).toBeVisible();
});
