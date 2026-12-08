import { expect, test } from "@playwright/test";

test("employee preview opens the four-step attendance route", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/masuk");
  await page.getByText("Buka pratinjau antarmuka").click();
  await page.getByRole("button", { name: "Karyawan" }).click();
  await expect(page).toHaveURL(/\/absen$/);
  await expect(
    page.getByRole("heading", { name: "Catat kehadiran" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Absen Masuk" })).toBeVisible();
});

test("role preview exposes staff navigation", async ({ page }) => {
  await page.goto("/masuk");
  await page.getByText("Buka pratinjau antarmuka").click();
  await page.getByRole("button", { name: "Supervisor" }).click();
  await expect(page).toHaveURL(/\/supervisor\/dasbor$/);
  await expect(
    page.getByRole("heading", { name: "Dasbor Supervisor" }),
  ).toBeVisible();
});
