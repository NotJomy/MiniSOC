import { expect, test } from "@playwright/test";
import { deleteUsers } from "../integration/users";
import { event, PRIVATE_NAME, rows, signInPrivate, watchErrors } from "./helpers";

let userId: string | undefined;
test.afterEach(async () => {
  await deleteUsers(userId);
  userId = undefined;
});

test("the first visit leads to an attack, and its alerts can be acknowledged", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/overview");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Attack a server and watch it get caught");

  // With the keyboard: the focus must not be lost when the button goes away.
  await page.getByRole("button", { name: "Run the full attack" }).press("Enter");
  const heading = page.getByRole("heading", { level: 1, name: "203.0.113.200 got in as admin" });
  await expect(heading).toBeFocused();
  await expect(page.getByText("Full attack: 3 new alerts.")).toBeVisible();
  await expect(page.getByText("3 alerts still open.")).toBeVisible();
  await expect(page.getByRole("img", { name: "Ports 21, 22, 23, 25, 80, 110, 139, 143, 443" })).toBeVisible();

  await expect(rows(page)).toHaveCount(3);
  await rows(page).first().getByRole("button", { name: "Acknowledge" }).click();
  await expect(page.getByText("2 alerts still open.")).toBeVisible();
  await expect(rows(page).first()).toContainText("Acknowledged");

  // The limit of the rules, told as it is.
  await page.getByRole("button", { name: "Run another attack" }).click();
  await page.getByRole("menuitem", { name: /^Distributed attack/ }).click();
  await expect(page.getByText("Distributed attack: no new alerts. The attacker got in unnoticed")).toBeVisible();
  await expect(rows(page).first()).toContainText("Acknowledged"); // read again, not undone

  // Less severe than what is on screen: it does not take its place, and the page says so.
  await page.getByRole("button", { name: "Run another attack" }).click();
  await page.getByRole("menuitem", { name: /^Port scan/ }).click();
  await expect(page.getByText("Port scan: 1 new alert. A more serious attack stays on screen")).toBeVisible();
  await expect(heading).toBeVisible();

  await page.getByRole("link", { name: "Login after brute force" }).click();
  await expect(page).toHaveURL(/\/alerts\?view=history&range=24h&rule=login_after_brute_force$/);
  await expect(rows(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("a range that cannot be loaded is never passed off as another", async ({ page }) => {
  await page.goto("/overview");
  await page.getByRole("button", { name: "Run: Port scan" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("203.0.113.99 scanned 15 ports");

  await page.route("**/rpc/overview_stats*", (route) => route.abort());
  await page.getByRole("link", { name: "Last 7 days" }).click();
  await expect(page.getByText("Could not load the last 7 days. Showing the last hour")).toBeVisible();
  await expect(page.getByRole("link", { name: "Last hour" })).toHaveAttribute("aria-current", "page");

  await page.unroute("**/rpc/overview_stats*");
  await page.getByRole("button", { name: "Retry now" }).click();
  await expect(page.getByText("Could not load")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Last 7 days" })).toHaveAttribute("aria-current", "page");
});

test("signing out elsewhere clears the attack of the account", async ({ context, baseURL }) => {
  const user = await signInPrivate(context, baseURL!, [
    ...[6, 5, 4, 3, 2].map((s) => event(s)),
    event(1, { outcome: "success" }),
  ]);
  userId = user.id;
  const page = await context.newPage();
  await page.goto("/overview");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`203.0.113.60 got in as ${PRIVATE_NAME}`);
  await expect(page.getByRole("button", { name: "Run another attack" })).toHaveCount(0);

  const leaving = await context.newPage();
  await leaving.goto("/agents");
  await leaving.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Attack a server and watch it get caught");
  await expect(page.getByText(PRIVATE_NAME)).toHaveCount(0);
  await expect(page.getByText("203.0.113.60")).toHaveCount(0);
});
