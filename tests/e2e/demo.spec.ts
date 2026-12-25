import { expect, test } from "@playwright/test";
import { rows, watchErrors } from "./helpers";

test("a visitor simulates an attack, sees it live and acknowledges an alert", async ({ page, context, browser }) => {
  const errors = watchErrors(page);
  await page.goto("/events");
  await expect(page.getByText("Demo session")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Live" })).toBeVisible();

  // A second tab that only listens: what appears in it came over the WebSocket.
  const alerts = await context.newPage();
  await alerts.goto("/alerts");
  await expect(alerts.getByRole("status").filter({ hasText: /Live\s*· 0 alerts/ })).toBeVisible();

  await page.getByRole("button", { name: "Run an attack" }).click();
  await page.getByRole("menuitem", { name: /^Full attack/ }).click();
  await expect(page.getByText("Full attack sent. Scan, failed logins, then access. Raises 3 alerts.")).toBeVisible();
  await expect.poll(() => rows(page).count()).toBeGreaterThan(5);
  await expect(rows(alerts)).toHaveCount(3);

  const critical = rows(alerts).filter({ hasText: "Login after brute force" });
  // The page itself never scrolls sideways, and on a laptop the whole table fits.
  const overflow = (selector: string) =>
    alerts.locator(selector).evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(await overflow("html")).toBe(0);
  expect(await overflow("main div.overflow-x-auto")).toBe(0);
  await critical.getByRole("button", { name: "Acknowledge" }).click();
  await expect(critical).toContainText("Acknowledged");
  await alerts.reload();
  await expect(rows(alerts)).toHaveCount(3);
  await expect(critical).toContainText("Acknowledged");
  await expect(rows(alerts).filter({ hasText: "Port scan" })).toContainText("Open");

  await alerts.setViewportSize({ width: 390, height: 800 });
  expect(await overflow("html")).toBe(0);
  await alerts.screenshot({ path: test.info().outputPath("mobile.png") });

  // Another visitor sees nothing of this.
  const other = await (await browser.newContext()).newPage();
  await other.goto("/alerts");
  await expect(other.getByRole("status").filter({ hasText: /Live\s*· 0 alerts/ })).toBeVisible();
  await expect(other.getByText("No alerts yet.")).toBeVisible();

  expect(errors).toEqual([]);
});
