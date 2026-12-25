import { expect, test } from "@playwright/test";
import { deleteUsers } from "../integration/users";
import { event, PRIVATE_NAME, rows, signInPrivate, watchErrors } from "./helpers";

let userId: string | undefined;
test.afterEach(async () => {
  await deleteUsers(userId);
  userId = undefined;
});

test("signing out in one tab leaves nothing of the account in the others", async ({ context, baseURL }) => {
  const user = await signInPrivate(context, baseURL!, [5, 4, 3, 2, 1].map((s) => event(s)));
  userId = user.id;

  const open = async (path: string) => {
    const page = await context.newPage();
    await page.goto(path);
    await expect(rows(page).filter({ hasText: PRIVATE_NAME }).first()).toBeVisible();
    return page;
  };
  const [live, history, hidden] = [
    await open("/alerts"),
    await open("/events?view=history"),
    await open("/events"),
  ];
  // Next keeps the page you leave in memory: it must not come back with the old rows.
  await hidden.getByRole("link", { name: "Agents" }).click();
  await expect(rows(hidden).filter({ hasText: "e2e" })).toBeVisible();

  const leaving = await context.newPage();
  await leaving.goto("/overview");
  await expect(leaving.getByText(user.email)).toBeVisible();
  await leaving.getByRole("button", { name: "Sign out" }).click();
  await expect(leaving.getByText("Demo session")).toBeVisible();

  for (const page of [live, history]) {
    await expect(page.getByText(PRIVATE_NAME)).toHaveCount(0);
    await expect(page.getByText(user.email)).toHaveCount(0);
  }
  await hidden.getByRole("link", { name: "Events" }).click();
  await expect(hidden.getByText("No events yet.")).toBeVisible();
  await expect(hidden.getByText(PRIVATE_NAME)).toHaveCount(0);
});

test("history: pages, filters, the back button and invalid links", async ({ page, context, baseURL }) => {
  const errors = watchErrors(page);
  const quiet = { category: "process", source: "system", outcome: "success", src_ip: undefined };
  const user = await signInPrivate(context, baseURL!, [
    ...Array.from({ length: 60 }, (_, i) => event(100 + i, quiet)),
    ...[6, 5, 4, 3, 2].map((s) => event(s)),
    event(1, { outcome: "success" }),
  ]);
  userId = user.id;

  await page.goto("/events?view=history");
  await expect(rows(page)).toHaveCount(50);
  await page.getByRole("button", { name: "Load older" }).click();
  await expect(rows(page)).toHaveCount(66);

  await page.locator("select[name=source]").selectOption("auth");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/source=auth/);
  await expect(rows(page)).toHaveCount(6);
  await page.goBack();
  await expect(page).not.toHaveURL(/source=auth/);
  await expect(rows(page)).toHaveCount(50);

  await page.goto("/alerts?view=history&severity=critical");
  await expect(rows(page)).toHaveCount(1);
  await rows(page).getByRole("button", { name: "Acknowledge" }).click();
  await expect(rows(page)).toContainText("Acknowledged");
  await page.locator("select[name=severity]").selectOption("");
  await page.locator("select[name=status]").selectOption("open");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("Brute-force login");

  await page.goto("/alerts?view=history&severity=critical'--");
  await expect(page.getByText("The filters in this link are not valid.")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});
