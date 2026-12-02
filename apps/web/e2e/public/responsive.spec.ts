import { expect, test } from "@playwright/test"

for (const path of ["/", "/login", "/signup"]) {
  test(`${path} não possui rolagem horizontal`, async ({ page }) => {
    await page.goto(path)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })
}

test("CTA principal visível na primeira dobra", async ({ page }) => {
  await page.goto("/")
  await expect(page.getByRole("link", { name: /Começar agora/ })).toBeInViewport()
})
