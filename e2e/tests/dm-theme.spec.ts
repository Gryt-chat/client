import { establish } from "../support/dm";
import { expect, test } from "../support/fixtures";

test("a DM theme reaches the other side without a badge, and the DM still says it's encrypted", async ({ newMember }) => {
  const a = await newMember();
  const b = await newMember();
  await establish(a, b);

  await b.page.locator('[data-gryt="sidebar"]').getByRole("button", { name: "Gryt E2E", exact: true }).click();

  const panel = a.page.locator('[data-gryt="dm-info"]');
  await panel.getByRole("button", { name: /^Theme/ }).click();
  await panel.getByRole("radio", { name: "Garden", exact: true }).click();
  await panel.getByRole("button", { name: "Back" }).click();
  await expect(a.page.getByText("You changed the theme")).toBeVisible();
  await expect(a.page.getByText("This conversation is encrypted.")).toBeVisible();

  await expect.poll(() => b.frames.some((f) => f.includes("changed the theme"))).toBe(true);
  await expect(b.page.getByRole("button", { name: "Direct messages", exact: true })).toBeVisible();

  await b.page.getByRole("button", { name: "Direct messages", exact: true }).click();
  await b.page.locator('[data-gryt="dm-row"]', { hasText: a.name }).click();
  await expect(b.page.getByText("This conversation is encrypted.")).toBeVisible();
  await expect(b.page.locator('[data-gryt="dm-info"]').getByRole("button", { name: /^Theme/ })).toContainText("Garden");
});
