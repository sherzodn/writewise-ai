import { expect, test, type Page } from "@playwright/test";
import { E2E_EMAIL, E2E_PASSWORD } from "./global-setup";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_EMAIL);
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: /Salom, Salohiddin/ })).toBeVisible();
}

/** Answer whatever item is on screen: first option for MC, a typed answer otherwise. */
async function answerCurrent(page: Page, typed = "test answer") {
  const radios = page.getByRole("radio");
  await radios.or(page.getByLabel("Your answer")).first().waitFor();
  if ((await radios.count()) > 0) {
    await radios.first().check();
  } else {
    await page.getByLabel("Your answer").fill(typed);
  }
}

const nav = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();

test.describe.configure({ mode: "serial" });

test("unauthenticated visitors are sent to the login page", async ({ page }) => {
  await page.goto("/practice");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email").fill(E2E_EMAIL);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Invalid email or password." })).toBeVisible();
});

test("full Phase 1 journey: diagnostic → plan → practice → Mistake Bank → vocabulary → settings", async ({ page }) => {
  await login(page);

  // Before the diagnostic, the plan starts with it and nothing is assessed.
  await expect(page.getByText("Start with the diagnostic", { exact: true })).toBeVisible();
  const planList = page.getByRole("list").filter({ hasText: "Diagnostic assessment" }).first();
  await expect(planList).toBeVisible();
  await expect(page.getByRole("cell", { name: "Not assessed" }).first()).toBeVisible();

  // Start the diagnostic from the plan.
  await page.getByRole("listitem").filter({ hasText: "Diagnostic assessment" }).getByRole("button", { name: "Start" }).click();
  await expect(page).toHaveURL(/\/diagnostic$/);

  // Part 1: answer every item (feedback is withheld during the diagnostic).
  const counter = page.getByText(/^\d+ \/ \d+$/);
  const total = Number((await counter.textContent())!.split("/")[1]);
  expect(total).toBeGreaterThanOrEqual(25);
  for (let i = 1; i <= total; i++) {
    await expect(counter).toHaveText(`${i} / ${total}`);
    await answerCurrent(page);
    await page.getByRole("button", { name: "Save answer" }).click();
    // Feedback is withheld during the diagnostic.
    await expect(page.getByText(/^(Correct|Not quite)$/)).toHaveCount(0);
    if (i < total) await expect(counter).toHaveText(`${i + 1} / ${total}`);
  }
  await expect(page.getByText("Part 1 complete")).toBeVisible();

  // Part 2: writing sample.
  const essay = Array(70).fill("Free public transport may reduce traffic congestion.").join(" ");
  await page.getByLabel("Your response").fill(essay);
  await expect(page.getByText(/490 words/)).toBeVisible();
  await page.getByRole("button", { name: "Finish diagnostic" }).click();
  await expect(page.getByRole("heading", { name: "Diagnostic results" })).toBeVisible();
  await expect(page.getByText("provisional").first()).toBeVisible();
  await expect(page.getByText(/not IELTS bands|Not assessed/).first()).toBeVisible();

  // Dashboard: skill profile now has evidence; mistakes are recorded.
  await nav(page, "Today");
  await expect(page.getByText(/answers · 1 day/).first()).toBeVisible();

  // Mistake Bank → targeted practice with explanations.
  await nav(page, "Mistake Bank");
  await expect(page.getByRole("heading", { name: "Mistake Bank" })).toBeVisible();
  await page.getByRole("button", { name: "Practise this" }).first().click();
  await expect(page).toHaveURL(/\/practice\/.+/);
  await answerCurrent(page, "the");
  await page.getByRole("button", { name: "Check answer" }).click();
  await expect(page.getByText(/^(Correct|Not quite)$/)).toBeVisible();
  await expect(page.locator("[lang=uz]").first()).toBeVisible(); // bilingual explanation shown

  // Vocabulary: active recall, wrong answer → only "Again" is offered.
  await nav(page, "Vocabulary");
  await page.getByLabel("Missing word").fill("zzzz");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByText("The answer is:")).toBeVisible();
  await expect(page.getByRole("button", { name: "Good" })).toHaveCount(0);
  await page.getByRole("button", { name: "Again" }).click();
  await expect(page.getByText("2 / 8")).toBeVisible();

  // Writing practice saves a submission, the AI examiner (fake provider in E2E) evaluates it, the student revises.
  await nav(page, "Writing");
  await page.getByLabel("Your response").fill(Array(30).fill("Students should contribute to the cost of their studies.").join(" "));
  await page.getByRole("button", { name: "Submit writing" }).click();
  await expect(page.getByText(/Saved \(270 words\)/)).toBeVisible();
  await page.getByRole("button", { name: "Evaluate with AI examiner" }).click();
  await expect(page.getByTestId("overall-band")).toHaveText("~6.0");
  await expect(page.getByText(/not an official IELTS result/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "The four criteria" })).toBeVisible();
  const item = page.getByTestId("feedback-item").first();
  await item.getByLabel("Your revision").fill("Students should pay part of the cost of their own studies.");
  await item.getByRole("button", { name: "Check my revision" }).click();
  await expect(item.getByText("The revision corrects the original problem.")).toBeVisible();
  await nav(page, "Writing");
  await expect(page.getByText("Estimated band ~6.0").first()).toBeVisible();

  // Settings: switch to immersion → Uzbek disappears from practice.
  await nav(page, "Settings");
  await page.getByLabel(/English immersion/).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Preferences saved.")).toBeVisible();
  await nav(page, "Practice");
  await page.getByRole("button", { name: /Practise articles/ }).click();
  await expect(page).toHaveURL(/\/practice\/.+/);
  await expect(page.locator("[lang=uz]")).toHaveCount(0);

  // Sign out.
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test("dashboard is usable on a phone-sized screen @mobile", async ({ page }) => {
  await login(page);
  await expect(page.getByRole("heading", { name: "Today's plan" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
