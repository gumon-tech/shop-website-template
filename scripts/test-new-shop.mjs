// Self-test for scripts/new-shop.mjs: runs it on copies of this repository (no network, no node_modules needed) and checks
// that a good brief produces a repository every validator accepts, and that bad briefs write nothing.
// Run: node scripts/test-new-shop.mjs
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const before = JSON.parse(readFileSync(path.join(root, "data/shop.json"), "utf8")).shopId;
const example = JSON.parse(readFileSync(path.join(root, "examples/new-shop.example.json"), "utf8"));
let failed = 0;
const t = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name}\n${detail}`);
  }
};

function copyRepo() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "new-shop-"));
  for (const d of ["data", "content", "scripts", "examples", "public", ".github"]) cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  return dir;
}
function newShop(brief, flags = ["--skip-images"], dir = copyRepo()) {
  const f = path.join(dir, "brief.json");
  writeFileSync(f, JSON.stringify(brief));
  const r = spawnSync(process.execPath, [path.join(dir, "scripts/new-shop.mjs"), f, ...flags], { cwd: dir, encoding: "utf8" });
  return { dir, r, json: (rel) => JSON.parse(readFileSync(path.join(dir, rel), "utf8")) };
}
const node = (dir, script, ...a) => spawnSync(process.execPath, [path.join(dir, script), ...a], { cwd: dir, encoding: "utf8" });

// 1. The example brief (with --allow-example), then every validator that needs no node_modules.
{
  const { dir, r, json } = newShop(example, ["--skip-images", "--allow-example"]);
  t("example brief is accepted", r.status === 0, r.stderr + r.stdout);
  if (r.status === 0) {
    t("data/shop.json is the identity", JSON.stringify(json("data/shop.json")) === JSON.stringify({ shopId: "lotus-thai-spa", name: "Lotus Thai Spa", country: "GB", timezone: "Europe/London", locale: "en-GB" }));
    t("whatsapp same-as-phone", json("data/business.json").whatsapp === "442079460123");
    t("hours written", json("data/hours.json").hours.Thursday?.closes === "20:00" && json("data/hours.json").hours.Monday === null);
    t("services written with option text", json("data/services.json").services.map((s) => s.option).join() === "1 hour,90 minutes");
    t("brand shades derived", /^#[0-9A-F]{6}$/.test(json("data/brand.json").colors.primary_deep));
    t("no CNAME without a domain", !existsSync(path.join(dir, "public/CNAME")));
    t("photo slots for the new treatment", json("scripts/lib/photo-slots.json").slots.some((s) => s.id === "treatment.thai-massage.card"));
    for (const v of ["check-template.mjs", "sync-slots.mjs --check", "validate-services.mjs", "validate-copy.mjs", "validate-seo.mjs", "validate-promotions.mjs", "validate-hours.mjs", "validate-closures.mjs", "validate-notice.mjs", "validate-faq-extra.mjs"]) {
      const [s, ...a] = v.split(" ");
      const x = node(dir, `scripts/${s}`, ...a);
      t(`after new-shop: ${v}`, x.status === 0, x.stderr + x.stdout);
    }
  }
  rmSync(dir, { recursive: true, force: true });
}

// 2. A domain writes public/CNAME.
{
  const { dir, r } = newShop({ ...example, _example: undefined, shopId: "rose-beauty", name: "Rose Beauty Rooms", domain: "www.rosebeautyrooms.co.uk", services: undefined, promotions: undefined, faq: undefined });
  t("domain writes public/CNAME", r.status === 0 && readFileSync(path.join(dir, "public/CNAME"), "utf8").trim() === "www.rosebeautyrooms.co.uk", r.stderr);
  rmSync(dir, { recursive: true, force: true });
}

// 3. A second run for the same shop keeps what the shop system owns; another shopId writes everything.
{
  const brief = {
    ...example,
    _example: undefined,
    faq: [{ question: "Is there parking?", answer: "Yes, behind the building." }],
    promotions: [{ title: "Autumn offer", detail: "Ten per cent off.", starts: "2030-10-01", ends: "2030-10-31" }],
  };
  const first = newShop(brief);
  const { dir, json } = first;
  t("re-run: first run is accepted", first.r.status === 0, first.r.stderr + first.r.stdout);
  const edit = (rel, change) => {
    const d = json(rel);
    change(d);
    writeFileSync(path.join(dir, rel), JSON.stringify(d));
  };
  // One day stays closed: the files are kept when any day is open, not only when all are.
  edit("data/hours.json", (d) => Object.assign(d.hours, { Monday: { opens: "09:00", closes: "12:00" }, Tuesday: null }));
  edit("data/services.json", (d) => (d.services[0].price_gbp = 99));
  edit("data/faq-extra.json", (d) => d.questions.push({ ...d.questions[0], code: "Q-ADDED" }));
  edit("data/promotions.json", (d) => d.promotions.push({ ...d.promotions[0], code: "P-ADDED" }));
  const owned = ["data/hours.json", "data/services.json", "data/faq-extra.json", "data/promotions.json"];
  const read = (rel) => readFileSync(path.join(dir, rel), "utf8");
  const edited = owned.map(read);
  const changed = { ...brief, tagline: "A new line for the footer" };

  const again = newShop(changed, ["--skip-images"], dir);
  t("re-run: accepted", again.r.status === 0, again.r.stderr + again.r.stdout);
  owned.forEach((rel, i) => t(`re-run: keeps ${rel}`, read(rel) === edited[i], read(rel)));
  t("re-run: a changed tagline is still written", json("data/business.json").tagline === changed.tagline);
  t("re-run: says what was kept and names the flag", owned.every((rel) => again.r.stdout.includes(rel)) && again.r.stdout.includes("--replace-shop-data"), again.r.stdout);

  edit("data/hours.json", (d) => Object.keys(d.hours).forEach((day) => (d.hours[day] = null)));
  edit("data/services.json", (d) => (d.services = []));
  edit("data/faq-extra.json", (d) => (d.questions = []));
  edit("data/promotions.json", (d) => (d.promotions = []));
  const filled = newShop(changed, ["--skip-images"], dir);
  t(
    "re-run: fills files that are still empty",
    filled.r.status === 0 && json("data/hours.json").hours.Thursday?.closes === "20:00" && json("data/services.json").services.length === 2 && json("data/faq-extra.json").questions.length === 1 && json("data/promotions.json").promotions.length === 1,
    filled.r.stderr + filled.r.stdout,
  );

  const overwritten = () => json("data/hours.json").hours.Monday === null && json("data/services.json").services[0].price_gbp !== 99 && json("data/faq-extra.json").questions.length === 1 && json("data/promotions.json").promotions.length === 1;
  const restore = () => owned.forEach((rel, i) => writeFileSync(path.join(dir, rel), edited[i]));

  restore();
  const replaced = newShop(changed, ["--skip-images", "--replace-shop-data"], dir);
  t("--replace-shop-data overwrites them", replaced.r.status === 0 && overwritten(), replaced.r.stderr + replaced.r.stdout);

  restore();
  const noHours = newShop({ ...changed, hours: undefined }, ["--skip-images", "--replace-shop-data"], dir);
  t("--replace-shop-data leaves hours alone when the brief gives none", noHours.r.status === 0 && read(owned[0]) === edited[0] && json("data/services.json").services[0].price_gbp !== 99, noHours.r.stderr + noHours.r.stdout + read(owned[0]));

  restore();
  const otherNoHours = newShop({ ...changed, shopId: "lily-spa", hours: undefined }, ["--skip-images"], dir);
  t("another shopId without hours writes all days closed", otherNoHours.r.status === 0 && Object.values(json("data/hours.json").hours).every((v) => v === null), otherNoHours.r.stderr + otherNoHours.r.stdout);

  restore();
  edit("data/shop.json", (d) => (d.shopId = brief.shopId));
  const other = newShop({ ...changed, shopId: "rose-beauty" }, ["--skip-images"], dir);
  t("another shopId writes everything", other.r.status === 0 && overwritten(), other.r.stderr + other.r.stdout);
  rmSync(dir, { recursive: true, force: true });
}

// 4. A first run that fails its checks leaves the bad file behind; the corrected re-run says what it kept.
{
  const brief = { ...example, _example: undefined };
  // Built here so that this file itself does not look like it holds a token.
  const token = "ghp_" + "a".repeat(36);
  const first = newShop({ ...brief, faq: [{ question: "Is there parking?", answer: token }] });
  const { dir, json } = first;
  t("failed first run: a FAQ that check-template rejects", first.r.status === 1 && first.r.stderr.includes("data/faq-extra.json"), first.r.stderr + first.r.stdout);
  const fixed = { ...brief, faq: [{ question: "Is there parking?", answer: "Yes, behind the building." }] };
  const again = newShop(fixed, ["--skip-images"], dir);
  t("failed first run: the re-run still says what it kept", again.r.status === 1 && /kept as they are.*data\/faq-extra\.json.*--replace-shop-data/.test(again.r.stdout), again.r.stderr + again.r.stdout);
  const replaced = newShop(fixed, ["--skip-images", "--replace-shop-data"], dir);
  t("failed first run: --replace-shop-data recovers", replaced.r.status === 0 && json("data/faq-extra.json").questions[0].answer === "Yes, behind the building.", replaced.r.stderr + replaced.r.stdout);
  rmSync(dir, { recursive: true, force: true });
}

// 5. Bad briefs write nothing.
const bad = [
  ["the example file without --allow-example", example],
  ["placeholder name", { ...example, _example: undefined, name: "Example Shop" }],
  ["placeholder email", { ...example, _example: undefined, email: "hello@example.com" }],
  ["fiction-range mobile", { ...example, _example: undefined, phone: "+44 7700 900123" }],
  ["bad timezone", { ...example, _example: undefined, timezone: "London" }],
  ["bad shopId", { ...example, _example: undefined, shopId: "Lotus Spa" }],
  ["shopId example", { ...example, _example: undefined, shopId: "example" }],
  ["bad hours", { ...example, _example: undefined, hours: { Monday: "9-5" } }],
  ["bad colour", { ...example, _example: undefined, brand: { primary: "green", accent: "#C9A227" } }],
  ["unknown field", { ...example, _example: undefined, colour: "#000000" }],
  ["another language", { ...example, _example: undefined, languages: ["th-TH"] }],
];
for (const [name, brief] of bad) {
  const { dir, r, json } = newShop(brief);
  t(`refused: ${name}`, r.status === 1 && json("data/shop.json").shopId === before, r.stdout + r.stderr);
  rmSync(dir, { recursive: true, force: true });
}

if (failed) process.exit(1);
console.log("new-shop tests passed");
